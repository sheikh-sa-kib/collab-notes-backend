import { NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthUser } from '@/lib/auth';
import { query, queryOneOrNone, transaction } from '@/lib/db';
import { successResponse, errorResponse, checkRole } from '@/lib/errors';
import { RoleSchema } from '@marginalia/shared';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const AddMemberSchema = z.object({
  email: z.string().email(),
  role: RoleSchema,
});

export async function GET(req: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user) {
    return errorResponse('Not authenticated', 'UNAUTHORIZED', 401);
  }

  const { id } = await context.params;
  const access = await checkRole(id, user.id, 'viewer');
  if (!access.allowed) {
    return errorResponse(access.error, access.code, access.status);
  }
  const docId = access.docId!; // the share sheet passes the slug; SQL needs the uuid

  const members = await query(
    `SELECT u.id, u.name, u.email, u.color_seed as "colorSeed", m.role, m.created_at as "createdAt"
     FROM document_members m
     JOIN users u ON u.id = m.user_id
     WHERE m.document_id = $1
     ORDER BY m.created_at ASC`,
    [docId]
  );

  return successResponse({ members });
}

export async function POST(req: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user) {
    return errorResponse('Not authenticated', 'UNAUTHORIZED', 401);
  }

  const { id } = await context.params;
  const access = await checkRole(id, user.id, 'owner');
  if (!access.allowed) {
    return errorResponse(access.error, access.code, access.status);
  }
  const docId = access.docId!;

  try {
    const body = await req.json();
    const parsed = AddMemberSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('Invalid email or role', 'VALIDATION_ERROR', 400);
    }

    const { email, role } = parsed.data;

    const targetUser = await queryOneOrNone<{ id: string }>(
      `SELECT id FROM users WHERE email = $1`,
      [email]
    );

    if (!targetUser) {
      return errorResponse('User with this email not found', 'VALIDATION_ERROR', 404);
    }

    if (role === 'owner') {
      return errorResponse('Cannot assign another owner; document must have exactly one owner', 'VALIDATION_ERROR', 400);
    }

    const added = await transaction(async (client) => {
      // New members only: re-adding would overwrite an existing role (demoting the owner left
      // the doc ownerless) and skip the live-socket downgrade. Role changes go through PATCH.
      const { rowCount } = await client.query(
        `INSERT INTO document_members (document_id, user_id, role, invited_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (document_id, user_id) DO NOTHING`,
        [docId, targetUser.id, role, user.id]
      );
      if (!rowCount) return false;
      // Casts required: jsonb_build_object is variadic "any" (untyped params fail with 42P18)
      await client.query(
        `INSERT INTO doc_activity (document_id, actor_id, kind, payload)
         VALUES ($1, $2, 'member_added', jsonb_build_object('userId', $3::uuid, 'role', $4::text))`,
        [docId, user.id, targetUser.id, role]
      );
      return true;
    });
    if (!added) {
      return errorResponse('This person already has access; change their role instead', 'VALIDATION_ERROR', 409);
    }

    return successResponse({ added: true, userId: targetUser.id, role }, 201);
  } catch (err: any) {
    console.error('[MEMBER ADD ERROR]', err);
    return errorResponse('Failed to add member', 'INTERNAL_ERROR', 500);
  }
}
