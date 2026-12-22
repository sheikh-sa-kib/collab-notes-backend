import * as Y from 'yjs';
import argon2 from 'argon2';
import { pool } from '../lib/db';

function createTipTapDoc(title: string, paragraphs: string[]): { ydoc: Y.Doc; plainText: string; state: Buffer } {
  const ydoc = new Y.Doc();
  const meta = ydoc.getMap('meta');
  meta.set('title', title);

  const fragment = ydoc.getXmlFragment('default');
  const plainTextParts: string[] = [];

  paragraphs.forEach((pText) => {
    const p = new Y.XmlElement('paragraph');
    const textNode = new Y.XmlText(pText);
    p.insert(0, [textNode]);
    fragment.push([p]);
    plainTextParts.push(pText);
  });

  const plainText = plainTextParts.join('\n\n');
  const state = Buffer.from(Y.encodeStateAsUpdate(ydoc));
  return { ydoc, plainText, state };
}

async function seed() {
  console.log('[SEED] Starting seed process...');
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Clean existing data in reverse FK order
    await client.query(`
      TRUNCATE doc_activity, doc_updates, doc_snapshots, document_members, link_shares, documents, sessions, users CASCADE;
    `);

    const passwordHash = await argon2.hash('password123');

    // 1. Users
    const usersData = [
      { email: 'you@marginalia.test', name: 'You', colorSeed: 0 },
      { email: 'nadia@marginalia.test', name: 'Nadia', colorSeed: 1 },
      { email: 'rafi@marginalia.test', name: 'Rafi', colorSeed: 2 },
      { email: 'sami@marginalia.test', name: 'Sami', colorSeed: 3 },
    ];

    const usersMap: Record<string, string> = {};

    for (const u of usersData) {
      const { rows } = await client.query(
        `INSERT INTO users (email, name, password_hash, color_seed)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [u.email, u.name, passwordHash, u.colorSeed]
      );
      usersMap[u.email] = rows[0].id;
    }

    console.log('[SEED] Users created:', Object.keys(usersMap));

    const youId = usersMap['you@marginalia.test'];
    const nadiaId = usersMap['nadia@marginalia.test'];
    const rafiId = usersMap['rafi@marginalia.test'];
    const samiId = usersMap['sami@marginalia.test'];

    // 2. Documents
    // Doc 1: Field notes, October (Long document with 50 paragraphs)
    const p50: string[] = [];
    for (let i = 1; i <= 50; i++) {
      p50.push(
        `Paragraph ${i}: We were trying to work out whether the margin rule could carry presence without turning into a minimap, and it turns out it can, because people do not move that often. Realtime collaboration relies on deterministic merge semantics, bounded append logs, and efficient state vectors.`
      );
    }
    const doc1Data = createTipTapDoc('Field notes, October', p50);

    const { rows: [doc1] } = await client.query(
      `INSERT INTO documents (owner_id, slug, title, plain_text, search_vector, state_bytes, update_count, last_editor_id)
       VALUES ($1, $2, $3, $4, to_tsvector('english', $3 || ' ' || $4), $5, 0, $6)
       RETURNING id`,
      [nadiaId, 'field-notes-october', 'Field notes, October', doc1Data.plainText, doc1Data.state.length, nadiaId]
    );

    await client.query(
      `INSERT INTO doc_snapshots (document_id, state, through_seq, byte_size) VALUES ($1, $2, 0, $3)`,
      [doc1.id, doc1Data.state, doc1Data.state.length]
    );

    // Members for Doc 1
    await client.query(
      `INSERT INTO document_members (document_id, user_id, role, invited_by) VALUES
       ($1, $2, 'owner', NULL),
       ($1, $3, 'editor', $2),
       ($1, $4, 'editor', $2),
       ($1, $5, 'viewer', $2)`,
      [doc1.id, nadiaId, youId, rafiId, samiId]
    );

    // Doc 2: Untitled (empty / minimal document)
    const doc2Data = createTipTapDoc('Untitled', ['Start writing.']);
    const { rows: [doc2] } = await client.query(
      `INSERT INTO documents (owner_id, slug, title, plain_text, search_vector, state_bytes, update_count, last_editor_id)
       VALUES ($1, $2, $3, $4, to_tsvector('english', $3 || ' ' || $4), $5, 0, $6)
       RETURNING id`,
      [youId, 'untitled-quick-thoughts', 'Untitled', doc2Data.plainText, doc2Data.state.length, youId]
    );

    await client.query(
      `INSERT INTO doc_snapshots (document_id, state, through_seq, byte_size) VALUES ($1, $2, 0, $3)`,
      [doc2.id, doc2Data.state, doc2Data.state.length]
    );

    await client.query(
      `INSERT INTO document_members (document_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [doc2.id, youId]
    );

    // Doc 3: Reading list (shared with all 4)
    const doc3Data = createTipTapDoc('Reading list', [
      'Yjs, Automerge, and why OT needs a central server to transform operations.',
      'A CRDT is a data structure which can be replicated across multiple nodes in a network, where nodes can update the state without central coordination, and where divergence resolves deterministically without lost characters.',
      'State vectors allow peers to exchange compact summaries of document history and request only the exact updates they are missing.'
    ]);
    const { rows: [doc3] } = await client.query(
      `INSERT INTO documents (owner_id, slug, title, plain_text, search_vector, state_bytes, update_count, last_editor_id)
       VALUES ($1, $2, $3, $4, to_tsvector('english', $3 || ' ' || $4), $5, 0, $6)
       RETURNING id`,
      [youId, 'reading-list', 'Reading list', doc3Data.plainText, doc3Data.state.length, youId]
    );

    await client.query(
      `INSERT INTO doc_snapshots (document_id, state, through_seq, byte_size) VALUES ($1, $2, 0, $3)`,
      [doc3.id, doc3Data.state, doc3Data.state.length]
    );

    await client.query(
      `INSERT INTO document_members (document_id, user_id, role, invited_by) VALUES
       ($1, $2, 'owner', NULL),
       ($1, $3, 'editor', $2),
       ($1, $4, 'editor', $2),
       ($1, $5, 'commenter', $2)`,
      [doc3.id, youId, nadiaId, rafiId, samiId]
    );

    // Doc 4: Read-only spec (owned by Rafi, shared with You as viewer)
    const doc4Data = createTipTapDoc('Architecture Spec (Read Only)', [
      'This document is strictly view-only for non-owners. Forged socket updates will be rejected with 4403.',
      'Permissions are enforced at the WebSocket connection boundary, not just in the UI controls.'
    ]);
    const { rows: [doc4] } = await client.query(
      `INSERT INTO documents (owner_id, slug, title, plain_text, search_vector, state_bytes, update_count, last_editor_id)
       VALUES ($1, $2, $3, $4, to_tsvector('english', $3 || ' ' || $4), $5, 0, $6)
       RETURNING id`,
      [rafiId, 'arch-spec-readonly', 'Architecture Spec (Read Only)', doc4Data.plainText, doc4Data.state.length, rafiId]
    );

    await client.query(
      `INSERT INTO doc_snapshots (document_id, state, through_seq, byte_size) VALUES ($1, $2, 0, $3)`,
      [doc4.id, doc4Data.state, doc4Data.state.length]
    );

    await client.query(
      `INSERT INTO document_members (document_id, user_id, role, invited_by) VALUES
       ($1, $2, 'owner', NULL),
       ($1, $3, 'viewer', $2)`,
      [doc4.id, rafiId, youId]
    );

    // Doc 5: Archived Research (archived_at set)
    const doc5Data = createTipTapDoc('Archived Research 2025', [
      'Archived notes are excluded from default queries unless explicitly requested.'
    ]);
    const { rows: [doc5] } = await client.query(
      `INSERT INTO documents (owner_id, slug, title, plain_text, search_vector, state_bytes, update_count, archived_at, last_editor_id)
       VALUES ($1, $2, $3, $4, to_tsvector('english', $3 || ' ' || $4), $5, 0, now(), $6)
       RETURNING id`,
      [youId, 'archived-research', 'Archived Research 2025', doc5Data.plainText, doc5Data.state.length, youId]
    );

    await client.query(
      `INSERT INTO doc_snapshots (document_id, state, through_seq, byte_size) VALUES ($1, $2, 0, $3)`,
      [doc5.id, doc5Data.state, doc5Data.state.length]
    );

    await client.query(
      `INSERT INTO document_members (document_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [doc5.id, youId]
    );

    // Doc 6: Trash Draft (deleted_at set)
    const doc6Data = createTipTapDoc('Deleted Draft', [
      'Soft-deleted documents are filtered by partial indices.'
    ]);
    const { rows: [doc6] } = await client.query(
      `INSERT INTO documents (owner_id, slug, title, plain_text, search_vector, state_bytes, update_count, deleted_at, last_editor_id)
       VALUES ($1, $2, $3, $4, to_tsvector('english', $3 || ' ' || $4), $5, 0, now(), $6)
       RETURNING id`,
      [youId, 'deleted-draft', 'Deleted Draft', doc6Data.plainText, doc6Data.state.length, youId]
    );

    await client.query(
      `INSERT INTO doc_snapshots (document_id, state, through_seq, byte_size) VALUES ($1, $2, 0, $3)`,
      [doc6.id, doc6Data.state, doc6Data.state.length]
    );

    await client.query(
      `INSERT INTO document_members (document_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [doc6.id, youId]
    );

    // 3. Activity feed rows
    await client.query(
      `INSERT INTO doc_activity (document_id, actor_id, kind, payload) VALUES
       ($1, $2, 'created', '{"title": "Field notes, October"}'::jsonb),
       ($1, $3, 'member_added', '{"userId": "${youId}", "role": "editor"}'::jsonb),
       ($4, $3, 'created', '{"title": "Reading list"}'::jsonb)`,
      [doc1.id, nadiaId, youId, doc3.id]
    );

    await client.query('COMMIT');
    console.log('[SEED] Successfully seeded 4 users, 6 documents with real Yjs CRDT state, memberships, and activity.');
    console.log('[SEED] Test accounts available (all passwords: "password123"):');
    usersData.forEach(u => console.log(`  - ${u.email} (${u.name})`));
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[SEED ERROR]', err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch(err => {
  console.error(err);
  process.exit(1);
});
