import { NextRequest } from 'next/server';
import { z } from 'zod';
import * as Y from 'yjs';
import crypto from 'crypto';
import { getAuthUser } from '@/lib/auth';
import { query, transaction } from '@/lib/db';
import { successResponse, errorResponse } from '@/lib/errors';

const CreateDocSchema = z.object({
  title: z.string().max(200).optional().default('Untitled'),
});

function slugify(text: string): string {
  const base = text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 40);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'note'}-${suffix}`;
}

export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return errorResponse('Not authenticated', 'UNAUTHORIZED', 401);
  }

  const { searchParams } = new URL(req.url);
  const cursorUpdated = searchParams.get('cursorUpdated');
  const cursorId = searchParams.get('cursorId');
  const limit = Math.min(parseInt(searchParams.get('limit') || '20', 10), 100);

  let sql = `
    SELECT d.id, d.slug, d.title, left(d.plain_text, 140) as snippet,
           d.updated_at as "updatedAt", u.name as "lastEditor", m.role as "myRole",
           (SELECT json_agg(p) FROM (
              SELECT mu.id, mu.name, mu.color_seed AS seed
              FROM document_members mm JOIN users mu ON mu.id = mm.user_id
              WHERE mm.document_id = d.id ORDER BY mm.created_at LIMIT 4) p) as members
    FROM documents d
    JOIN document_members m ON m.document_id = d.id AND m.user_id = $1
    LEFT JOIN users u ON u.id = d.last_editor_id
    WHERE d.deleted_at IS NULL AND d.archived_at IS NULL
  `;

  const params: any[] = [user.id];

  if (cursorUpdated && cursorId) {
    params.push(cursorUpdated, cursorId);
    sql += ` AND (d.updated_at, d.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid) `;
  }

  params.push(limit);
  sql += ` ORDER BY d.updated_at DESC, d.id DESC LIMIT $${params.length};`;

  const rows = await query(sql, params);

  const documents = rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    snippet: r.snippet || '',
    updatedAt: r.updatedAt.toISOString(),
    lastEditor: r.lastEditor,
    myRole: r.myRole,
    members: r.members || [],
  }));

  return successResponse({ documents });
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return errorResponse('Not authenticated', 'UNAUTHORIZED', 401);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const parsed = CreateDocSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('Invalid title', 'VALIDATION_ERROR', 400);
    }

    const title = parsed.data.title || 'Untitled';
    const slug = slugify(title);

    // Initial Y.Doc state
    const ydoc = new Y.Doc();
    ydoc.getMap('meta').set('title', title);
    ydoc.getXmlFragment('default');
    const state = Buffer.from(Y.encodeStateAsUpdate(ydoc));

    const result = await transaction(async (client) => {
      const { rows: [doc] } = await client.query(
        `INSERT INTO documents (owner_id, slug, title, plain_text, search_vector, state_bytes, update_count, last_editor_id)
         VALUES ($1, $2, $3, '', to_tsvector('english', $3), $4, 0, $1)
         RETURNING id, slug, title`,
        [user.id, slug, title, state.length]
      );

      await client.query(
        `INSERT INTO doc_snapshots (document_id, state, through_seq, byte_size)
         VALUES ($1, $2, 0, $3)`,
        [doc.id, state, state.length]
      );

      await client.query(
        `INSERT INTO document_members (document_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [doc.id, user.id]
      );

      await client.query(
        `INSERT INTO doc_activity (document_id, actor_id, kind, payload)
         VALUES ($1, $2, 'created', jsonb_build_object('title', $3::text))`,
        [doc.id, user.id, title]
      );

      return doc;
    });

    return successResponse(result, 201);
  } catch (err: any) {
    console.error('[DOC CREATE ERROR]', err);
    return errorResponse('Failed to create document', 'INTERNAL_ERROR', 500);
  }
}
