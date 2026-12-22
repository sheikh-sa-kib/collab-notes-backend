import { NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthUser } from '@/lib/auth';
import { query, queryOneOrNone } from '@/lib/db';
import { successResponse, errorResponse, checkRole } from '@/lib/errors';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const UpdateDocSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  archived: z.boolean().optional(),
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
  const docId = access.docId!; // checkRole accepts a slug; SQL below needs the uuid

  const doc = await queryOneOrNone<{
    id: string;
    slug: string;
    title: string;
    plain_text: string;
    state_bytes: number;
    update_count: number;
    updated_at: Date;
    created_at: Date;
    owner_id: string;
  }>(
    `SELECT id, slug, title, plain_text, state_bytes, update_count, updated_at, created_at, owner_id
     FROM documents
     WHERE id = $1 AND deleted_at IS NULL`,
    [docId]
  );

  if (!doc) {
    return errorResponse('Document not found', 'DOC_NOT_FOUND', 404);
  }

  const members = await query(
    `SELECT u.id, u.name, u.email, u.color_seed as "colorSeed", m.role
     FROM document_members m
     JOIN users u ON u.id = m.user_id
     WHERE m.document_id = $1
     ORDER BY m.created_at ASC`,
    [docId]
  );

  return successResponse({
    document: {
      id: doc.id,
      slug: doc.slug,
      title: doc.title,
      updatedAt: doc.updated_at.toISOString(),
      createdAt: doc.created_at.toISOString(),
      ownerId: doc.owner_id,
      myRole: access.role,
      members,
    },
  });
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user) {
    return errorResponse('Not authenticated', 'UNAUTHORIZED', 401);
  }

  const { id } = await context.params;
  const access = await checkRole(id, user.id, 'editor');
  if (!access.allowed) {
    return errorResponse(access.error, access.code, access.status);
  }
  const docId = access.docId!; // checkRole accepts a slug; SQL below needs the uuid

  try {
    const body = await req.json();
    const parsed = UpdateDocSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('Invalid update parameters', 'VALIDATION_ERROR', 400);
    }

    const { title, archived } = parsed.data;
    const updates: string[] = [];
    const params: any[] = [docId];

    if (title !== undefined) {
      params.push(title);
      updates.push(`title = $${params.length}`);
      params.push(title);
      updates.push(`search_vector = to_tsvector('english', $${params.length} || ' ' || plain_text)`);
    }

    if (archived !== undefined) {
      if (archived) {
        updates.push(`archived_at = now()`);
      } else {
        updates.push(`archived_at = NULL`);
      }
    }

    params.push(user.id);
    updates.push(`last_editor_id = $${params.length}`);
    updates.push(`updated_at = now()`);

    if (updates.length > 0) {
      await query(
        `UPDATE documents SET ${updates.join(', ')} WHERE id = $1 AND deleted_at IS NULL`,
        params
      );
    }

    return successResponse({ updated: true });
  } catch (err: any) {
    console.error('[DOC PATCH ERROR]', err);
    return errorResponse('Failed to update document', 'INTERNAL_ERROR', 500);
  }
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user) {
    return errorResponse('Not authenticated', 'UNAUTHORIZED', 401);
  }

  const { id } = await context.params;
  const access = await checkRole(id, user.id, 'owner');
  if (!access.allowed) {
    return errorResponse(access.error, access.code, access.status);
  }
  const docId = access.docId!; // checkRole accepts a slug; SQL below needs the uuid

  await query(
    `UPDATE documents SET deleted_at = now(), updated_at = now() WHERE id = $1`,
    [docId]
  );

  return successResponse({ deleted: true });
}
