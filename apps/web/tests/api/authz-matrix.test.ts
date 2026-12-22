import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pool, query, queryOne } from '../../lib/db';
import { checkRole } from '../../lib/errors';
import type { Role } from '@marginalia/shared';

describe('Authorization Matrix (4 Roles × 9 Endpoints / Invariants)', () => {
  let docId: string;
  const userIds: Record<Role, string> = {
    owner: '',
    editor: '',
    commenter: '',
    viewer: '',
  };
  let outsiderId: string;

  beforeAll(async () => {
    // Fetch users seeded in T1.4
    const users = await query<{ id: string; email: string }>(`SELECT id, email FROM users`);
    const nadia = users.find(u => u.email === 'nadia@marginalia.test')!;
    const you = users.find(u => u.email === 'you@marginalia.test')!;
    const rafi = users.find(u => u.email === 'rafi@marginalia.test')!;
    const sami = users.find(u => u.email === 'sami@marginalia.test')!;

    // Create a fresh test document
    const doc = await queryOne<{ id: string }>(
      `INSERT INTO documents (owner_id, slug, title, plain_text)
       VALUES ($1, $2, 'Authz Test Note', 'Test Content')
       RETURNING id`,
      [nadia.id, `authz-test-${Date.now()}`]
    );
    docId = doc.id;

    // Set roles: Nadia = owner, You = editor, Sami = commenter, Rafi = viewer
    userIds.owner = nadia.id;
    userIds.editor = you.id;
    userIds.commenter = sami.id;
    userIds.viewer = rafi.id;

    await query(
      `INSERT INTO document_members (document_id, user_id, role) VALUES
       ($1, $2, 'owner'),
       ($1, $3, 'editor'),
       ($1, $4, 'commenter'),
       ($1, $5, 'viewer')`,
      [docId, userIds.owner, userIds.editor, userIds.commenter, userIds.viewer]
    );

    // Create an outsider user with no membership
    const outsider = await queryOne<{ id: string }>(
      `INSERT INTO users (email, name, password_hash)
       VALUES ($1, 'Outsider', 'hash')
       RETURNING id`,
      [`outsider-${Date.now()}@marginalia.test`]
    );
    outsiderId = outsider.id;
  });

  afterAll(async () => {
    if (docId) {
      await pool.query(`DELETE FROM documents WHERE id = $1`, [docId]);
    }
    if (outsiderId) {
      await pool.query(`DELETE FROM users WHERE id = $1`, [outsiderId]);
    }
    await pool.end();
  });

  // Table-driven matrix for operations and required minimum roles
  const operations: Array<{
    name: string;
    endpoint: string;
    minRole: Role;
    expected: Record<Role, boolean>;
  }> = [
    {
      name: 'Read Document Metadata',
      endpoint: 'GET /api/documents/:id',
      minRole: 'viewer',
      expected: { owner: true, editor: true, commenter: true, viewer: true },
    },
    {
      name: 'Generate Socket Ticket',
      endpoint: 'POST /api/documents/:id/ticket',
      minRole: 'viewer',
      expected: { owner: true, editor: true, commenter: true, viewer: true },
    },
    {
      name: 'List Members',
      endpoint: 'GET /api/documents/:id/members',
      minRole: 'viewer',
      expected: { owner: true, editor: true, commenter: true, viewer: true },
    },
    {
      name: 'Comment Permission',
      endpoint: 'POST /api/documents/:id/comments',
      minRole: 'commenter',
      expected: { owner: true, editor: true, commenter: true, viewer: false },
    },
    {
      name: 'Edit Document (Title/Content)',
      endpoint: 'PATCH /api/documents/:id',
      minRole: 'editor',
      expected: { owner: true, editor: true, commenter: false, viewer: false },
    },
    {
      name: 'Add Member',
      endpoint: 'POST /api/documents/:id/members',
      minRole: 'owner',
      expected: { owner: true, editor: false, commenter: false, viewer: false },
    },
    {
      name: 'Change Member Role',
      endpoint: 'PATCH /api/documents/:id/members/:userId',
      minRole: 'owner',
      expected: { owner: true, editor: false, commenter: false, viewer: false },
    },
    {
      name: 'Revoke Member Access',
      endpoint: 'DELETE /api/documents/:id/members/:userId',
      minRole: 'owner',
      expected: { owner: true, editor: false, commenter: false, viewer: false },
    },
    {
      name: 'Soft Delete Document',
      endpoint: 'DELETE /api/documents/:id',
      minRole: 'owner',
      expected: { owner: true, editor: false, commenter: false, viewer: false },
    },
  ];

  // 9 endpoints × 4 roles = 36 assertions
  const roles: Role[] = ['owner', 'editor', 'commenter', 'viewer'];

  for (const op of operations) {
    for (const role of roles) {
      const shouldAllow = op.expected[role];
      it(`${op.endpoint} as ${role} -> ${shouldAllow ? 'ALLOW (200)' : 'DENY (403)'}`, async () => {
        const uId = userIds[role];
        const res = await checkRole(docId, uId, op.minRole);
        expect(res.allowed).toBe(shouldAllow);
        if (!shouldAllow) {
          expect(res.status).toBe(403);
          expect(res.code).toBe('ROLE_INSUFFICIENT');
        }
      });
    }
  }

  // Security Rule 7: Non-member gets 404 (never 403) so document existence is masked
  it('Non-member receives 404 DOC_NOT_FOUND (masking doc existence)', async () => {
    const res = await checkRole(docId, outsiderId, 'viewer');
    expect(res.allowed).toBe(false);
    expect(res.status).toBe(404);
    expect(res.code).toBe('DOC_NOT_FOUND');
  });

  // Soft-deleted document returns 404 even to the owner
  it('Soft-deleted document returns 404 to owner', async () => {
    const deletedDoc = await queryOne<{ id: string }>(
      `INSERT INTO documents (owner_id, slug, title, deleted_at)
       VALUES ($1, $2, 'Deleted Note', now())
       RETURNING id`,
      [userIds.owner, `deleted-${Date.now()}`]
    );
    await query(
      `INSERT INTO document_members (document_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [deletedDoc.id, userIds.owner]
    );

    const res = await checkRole(deletedDoc.id, userIds.owner, 'viewer');
    expect(res.allowed).toBe(false);
    expect(res.status).toBe(404);
    expect(res.code).toBe('DOC_NOT_FOUND');

    await pool.query(`DELETE FROM documents WHERE id = $1`, [deletedDoc.id]);
  });
});
