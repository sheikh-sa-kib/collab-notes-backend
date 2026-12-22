import { describe, it, expect, afterAll } from 'vitest';
import * as Y from 'yjs';
import { db } from '../src/auth';
import { flushUpdates, maybeCompact, loadDocumentState } from '../src/persistence';

describe('Persistence — compaction', () => {
  afterAll(async () => {
    await db.end();
  });

  it('compacts at the threshold, and edits flushed afterwards survive a reload', async () => {
    const owner = await db.query(`SELECT id FROM users WHERE email = 'nadia@marginalia.test'`);
    const {
      rows: [doc],
    } = await db.query(
      `INSERT INTO documents (owner_id, slug, title) VALUES ($1, $2, 'Compaction Test') RETURNING id`,
      [owner.rows[0].id, `compaction-test-${Date.now()}`]
    );

    const live = new Y.Doc();
    const text = live.getText('content');
    const edit = async (s: string) => {
      const before = Y.encodeStateVector(live);
      text.insert(text.length, s);
      await flushUpdates(doc.id, [Y.encodeStateAsUpdate(live, before)]);
    };

    try {
      for (let i = 0; i < 200; i++) await edit('a');
      expect(await maybeCompact(doc.id, live)).toBe(true);

      await edit('AFTER');

      // What the sync server does when a room is loaded after GC or a restart
      const reloaded = new Y.Doc();
      await loadDocumentState(doc.id, reloaded);
      expect(reloaded.getText('content').toString()).toBe(text.toString());
    } finally {
      await db.query(`DELETE FROM documents WHERE id = $1`, [doc.id]);
    }
  });
});
