import { NextRequest } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { query } from '@/lib/db';
import { successResponse, errorResponse } from '@/lib/errors';

export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return errorResponse('Not authenticated', 'UNAUTHORIZED', 401);
  }

  const { searchParams } = new URL(req.url);
  const q = searchParams.get('q')?.trim();

  if (!q) {
    return successResponse({ results: [] });
  }

  try {
    // Schema §4.4: Full-text search with membership join INSIDE the query
    const sql = `
      SELECT d.id, d.slug, d.title,
             ts_headline('english', d.plain_text, query_term, 'MaxFragments=2, MinWords=5, MaxWords=18') as excerpt,
             ts_rank(d.search_vector, query_term) as rank,
             d.updated_at as "updatedAt"
      FROM documents d
      JOIN document_members m ON m.document_id = d.id AND m.user_id = $2,
           websearch_to_tsquery('english', $1) query_term
      WHERE d.deleted_at IS NULL
        AND d.search_vector @@ query_term
      ORDER BY rank DESC, d.updated_at DESC
      LIMIT 20;
    `;

    const rows = await query(sql, [q, user.id]);

    const results = rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      excerpt: r.excerpt || '',
      updatedAt: r.updatedAt.toISOString(),
    }));

    return successResponse({ results });
  } catch (err: any) {
    console.error('[SEARCH ERROR]', err);
    return errorResponse('Search failed', 'INTERNAL_ERROR', 500);
  }
}
