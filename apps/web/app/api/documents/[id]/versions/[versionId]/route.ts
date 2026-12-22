import { NextRequest } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { queryOneOrNone } from '@/lib/db';
import { successResponse, errorResponse, checkRole } from '@/lib/errors';

interface RouteContext {
  params: Promise<{ id: string; versionId: string }>;
}

// GET /api/documents/:id/versions/:versionId — the Yjs state of one restore point (viewer+)
export async function GET(_req: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user) return errorResponse('Not authenticated', 'UNAUTHORIZED', 401);
  const { id, versionId } = await context.params;
  const access = await checkRole(id, user.id, 'viewer');
  if (!access.allowed) return errorResponse(access.error, access.code, access.status);
  if (!/^[0-9a-f-]{36}$/i.test(versionId)) return errorResponse('Version not found', 'DOC_NOT_FOUND', 404);

  // document_id in the WHERE clause: a version id from another document is a 404, not a leak
  const v = await queryOneOrNone<{ state: Buffer }>(
    `SELECT state FROM doc_versions WHERE id = $1 AND document_id = $2`,
    [versionId, access.docId]
  );
  if (!v) return errorResponse('Version not found', 'DOC_NOT_FOUND', 404);
  return successResponse({ state: v.state.toString('base64') });
}
