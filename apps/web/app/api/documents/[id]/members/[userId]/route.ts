import { NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthUser } from '@/lib/auth';
import { transaction } from '@/lib/db';
import { successResponse, errorResponse, checkRole } from '@/lib/errors';
import { RoleSchema } from '@marginalia/shared';

interface RouteContext {
  params: Promise<{ id: string; userId: string }>;
}

const UpdateRoleSchema = z.object({
  role: RoleSchema,
});

async function notifySyncRevoke(docId: string, userId: string, newRole: string | null) {
  try {
    const syncUrl = process.env.SYNC_INTERNAL_URL || 'http://localhost:4100';
    const secret = process.env.INTERNAL_API_SECRET || '';
    await fetch(`${syncUrl}/internal/revoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': secret,
      },
      body: JSON.stringify({ docId, userId, newRole }),
      signal: AbortSignal.timeout(2000),
    });
  } catch (err) {
    console.warn('[NOTIFY REVOKE WARNING] Could not reach sync server at /internal/revoke:', err);
  }
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user) {
    return errorResponse('Not authenticated', 'UNAUTHORIZED', 401);
  }

  const { id, userId } = await context.params;
  const access = await checkRole(id, user.id, 'owner');
  if (!access.allowed) {
    return errorResponse(access.error, access.code, access.status);
  }
  const docId = access.docId!; // the share sheet passes the slug; SQL and the sync server need the uuid

  if (userId === user.id) {
    return errorResponse('Owner cannot change own role', 'VALIDATION_ERROR', 400);
  }

  try {
    const body = await req.json();
    const parsed = UpdateRoleSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('Invalid role', 'VALIDATION_ERROR', 400);
    }

    const { role } = parsed.data;
    if (role === 'owner') {
      return errorResponse('Cannot assign another owner', 'VALIDATION_ERROR', 400);
    }

    await transaction(async (client) => {
      await client.query(
        `UPDATE document_members SET role = $1 WHERE document_id = $2 AND user_id = $3`,
        [role, docId, userId]
      );
      // Casts required: jsonb_build_object is variadic "any" (untyped params fail with 42P18)
      await client.query(
        `INSERT INTO doc_activity (document_id, actor_id, kind, payload)
         VALUES ($1, $2, 'member_role_changed', jsonb_build_object('userId', $3::uuid, 'newRole', $4::text))`,
        [docId, user.id, userId, role]
      );
    });

    // Notify sync server to downgrade or close socket in place
    await notifySyncRevoke(docId, userId, role);

    return successResponse({ updated: true, role });
  } catch (err: any) {
    console.error('[ROLE UPDATE ERROR]', err);
    return errorResponse('Failed to update role', 'INTERNAL_ERROR', 500);
  }
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user) {
    return errorResponse('Not authenticated', 'UNAUTHORIZED', 401);
  }

  const { id, userId } = await context.params;
  const access = await checkRole(id, user.id, 'owner');
  if (!access.allowed) {
    return errorResponse(access.error, access.code, access.status);
  }
  const docId = access.docId!;

  if (userId === user.id) {
    return errorResponse('Owner cannot remove self from document', 'VALIDATION_ERROR', 400);
  }

  await transaction(async (client) => {
    await client.query(`DELETE FROM document_members WHERE document_id = $1 AND user_id = $2`, [docId, userId]);
    await client.query(
      `INSERT INTO doc_activity (document_id, actor_id, kind, payload)
       VALUES ($1, $2, 'member_removed', jsonb_build_object('userId', $3::uuid))`,
      [docId, user.id, userId]
    );
  });

  // Notify sync server to disconnect socket immediately with code 4403
  await notifySyncRevoke(docId, userId, null);

  return successResponse({ removed: true });
}
