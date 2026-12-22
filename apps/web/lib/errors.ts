import { NextResponse } from 'next/server';
import type { ApiResponse, ErrorCode, Role } from '@marginalia/shared';
import { queryOneOrNone } from './db';

export function successResponse<T>(data: T, status = 200) {
  const body: ApiResponse<T> = {
    success: true,
    data,
    error: null,
  };
  return NextResponse.json(body, { status });
}

export function errorResponse(error: string, code: ErrorCode, status = 400) {
  const body: ApiResponse = {
    success: false,
    data: null,
    error,
    code,
  };
  return NextResponse.json(body, { status });
}

const ROLE_RANKS: Record<Role, number> = {
  viewer: 1,
  commenter: 2,
  editor: 3,
  owner: 4,
};

export async function checkRole(
  docIdOrSlug: string,
  userId: string,
  minRole: Role = 'viewer'
): Promise<{ allowed: boolean; role?: Role; docId?: string; status: number; code: ErrorCode; error: string }> {
  // Schema §4.2: Access check joins document to ensure not deleted
  // Security Rule 7: A missing membership returns 404, not 403, so document existence is not leaked.
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(docIdOrSlug);

  const row = await queryOneOrNone<{ role: Role; id: string }>(
    `SELECT m.role, d.id
     FROM document_members m
     JOIN documents d ON d.id = m.document_id AND d.deleted_at IS NULL
     WHERE ${isUuid ? 'd.id = $1' : 'd.slug = $1'} AND m.user_id = $2`,
    [docIdOrSlug, userId]
  );

  if (!row) {
    return {
      allowed: false,
      status: 404,
      code: 'DOC_NOT_FOUND',
      error: 'Document not found',
    };
  }

  const userRank = ROLE_RANKS[row.role] || 0;
  const reqRank = ROLE_RANKS[minRole] || 1;

  if (userRank < reqRank) {
    return {
      allowed: false,
      role: row.role,
      status: 403,
      code: 'ROLE_INSUFFICIENT',
      error: 'Insufficient permissions for this document',
    };
  }

  return {
    allowed: true,
    role: row.role,
    docId: row.id,
    status: 200,
    code: 'ROLE_INSUFFICIENT', // unused on allowed
    error: '',
  };
}
