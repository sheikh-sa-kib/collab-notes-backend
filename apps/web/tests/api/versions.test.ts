import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import * as Y from 'yjs';
import { pool, query, queryOne } from '../../lib/db';

const auth = vi.hoisted(() => ({ user: null as null | { id: string } }));
vi.mock('@/lib/auth', () => ({ getAuthUser: async () => auth.user }));

import { GET as list, POST as create } from '../../app/api/documents/[id]/versions/route';
import { GET as read } from '../../app/api/documents/[id]/versions/[versionId]/route';

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: object) => new Request('http://t/x', { method: 'POST', body: JSON.stringify(body) }) as never;
const get = () => new Request('http://t/x') as never;

describe('restore point API: roles and isolation', () => {
  let docId: string;
  let otherDocId: string;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const users = await query<{ id: string; email: string }>(`SELECT id, email FROM users`);
    ids.editor = users.find((u) => u.email === 'nadia@marginalia.test')!.id;
    ids.viewer = users.find((u) => u.email === 'rafi@marginalia.test')!.id;
    ids.outsider = users.find((u) => u.email === 'sami@marginalia.test')!.id;
    const mk = async (slug: string) =>
      (await queryOne<{ id: string }>(`INSERT INTO documents (owner_id, slug) VALUES ($1, $2) RETURNING id`, [ids.editor, slug])).id;
    docId = await mk(`versions-${Date.now()}`);
    otherDocId = await mk(`versions-other-${Date.now()}`);
    await query(`INSERT INTO document_members (document_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'viewer'), ($4, $2, 'owner')`,
      [docId, ids.editor, ids.viewer, otherDocId]);

    // Persisted content for the checkpoint to capture
    const d = new Y.Doc();
    d.getMap('meta').set('title', 'Versioned');
    await query(`INSERT INTO doc_updates (document_id, seq, update_data, byte_size) VALUES ($1, 1, $2, 1)`,
      [docId, Buffer.from(Y.encodeStateAsUpdate(d))]);
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM documents WHERE id = ANY($1)`, [[docId, otherDocId]]);
    await pool.end();
  });

  it('editor checkpoints; viewer can list and read but not create; outsider gets 404', async () => {
    auth.user = { id: ids.editor };
    const made = await create(post({ label: 'v1' }), ctx(docId));
    expect(made.status).toBe(201);
    const versionId = (await made.json()).data.version.id;

    auth.user = { id: ids.viewer };
    expect((await create(post({ label: 'nope' }), ctx(docId))).status).toBe(403);
    const listed = await (await list(get(), ctx(docId))).json();
    expect(listed.data.versions.map((v: { id: string }) => v.id)).toContain(versionId);

    const one = await (await read(get(), { params: Promise.resolve({ id: docId, versionId }) })).json();
    const restored = new Y.Doc();
    Y.applyUpdate(restored, Uint8Array.from(Buffer.from(one.data.state, 'base64')));
    expect(restored.getMap('meta').get('title')).toBe('Versioned');

    auth.user = { id: ids.outsider };
    expect((await list(get(), ctx(docId))).status).toBe(404);

    // A version id only resolves inside its own document
    auth.user = { id: ids.editor };
    expect((await read(get(), { params: Promise.resolve({ id: otherDocId, versionId }) })).status).toBe(404);
  });
});
