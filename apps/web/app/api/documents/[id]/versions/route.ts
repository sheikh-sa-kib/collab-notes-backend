import { NextRequest } from 'next/server';
import { z } from 'zod';
import * as Y from 'yjs';
import { getAuthUser } from '@/lib/auth';
import { query, transaction } from '@/lib/db';
import { successResponse, errorResponse, checkRole } from '@/lib/errors';
import { MAX_VERSIONS_PER_DOC } from '@/lib/collab/versions';

interface RouteContext {
  params: Promise<{ id: string }>;
}

// GET /api/documents/:id/versions — restore points, newest first (viewer+)
export async function GET(_req: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user) return errorResponse('Not authenticated', 'UNAUTHORIZED', 401);
  const access = await checkRole((await context.params).id, user.id, 'viewer');
  if (!access.allowed) return errorResponse(access.error, access.code, access.status);

  const versions = await query(
    `SELECT v.id, v.label, v.byte_size AS "byteSize", v.created_at AS "createdAt", u.name AS "createdBy"
       FROM doc_versions v LEFT JOIN users u ON u.id = v.created_by
      WHERE v.document_id = $1 ORDER BY v.created_at DESC LIMIT $2`,
    [access.docId, MAX_VERSIONS_PER_DOC]
  );
  return successResponse({ versions });
}

const CreateSchema = z.object({ label: z.string().trim().min(1).max(80).optional() });

// POST /api/documents/:id/versions — checkpoint the persisted state (editor+)
export async function POST(req: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user) return errorResponse('Not authenticated', 'UNAUTHORIZED', 401);
  const access = await checkRole((await context.params).id, user.id, 'editor');
  if (!access.allowed) return errorResponse(access.error, access.code, access.status);

  const parsed = CreateSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return errorResponse('Invalid label', 'VALIDATION_ERROR', 400);

  const version = await transaction(async (client) => {
    // Same reconstruction the sync server does on room load: snapshot + later updates
    const doc = new Y.Doc();
    const snap = await client.query(`SELECT state, through_seq FROM doc_snapshots WHERE document_id = $1`, [access.docId]);
    const throughSeq = snap.rows[0] ? Number(snap.rows[0].through_seq) : 0;
    if (snap.rows[0]) Y.applyUpdate(doc, new Uint8Array(snap.rows[0].state));
    const ups = await client.query(
      `SELECT update_data FROM doc_updates WHERE document_id = $1 AND seq > $2 ORDER BY seq`,
      [access.docId, throughSeq]
    );
    for (const r of ups.rows) Y.applyUpdate(doc, new Uint8Array(r.update_data));
    const state = Buffer.from(Y.encodeStateAsUpdate(doc));
    doc.destroy();

    const { rows } = await client.query(
      `INSERT INTO doc_versions (document_id, state, byte_size, label, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, label, byte_size AS "byteSize", created_at AS "createdAt"`,
      [access.docId, state, state.byteLength, parsed.data.label ?? null, user.id]
    );
    await client.query(
      `DELETE FROM doc_versions WHERE document_id = $1 AND id NOT IN
         (SELECT id FROM doc_versions WHERE document_id = $1 ORDER BY created_at DESC LIMIT $2)`,
      [access.docId, MAX_VERSIONS_PER_DOC]
    );
    return rows[0];
  });
  return successResponse({ version }, 201);
}
