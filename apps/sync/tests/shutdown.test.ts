import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as Y from 'yjs';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

import { db } from '../src/auth';
import { RoomRegistry } from '../src/rooms';

describe('Phase 10 — Hardening & Graceful Shutdown Test', () => {
  const rooms = new RoomRegistry();
  const testDocId = crypto.randomUUID();
  let ownerId: string;

  beforeAll(async () => {
    // Seeded user ids are regenerated on every seed, so resolve by email (as socket.test.ts does)
    const owner = await db.query(`SELECT id FROM users WHERE email = 'nadia@marginalia.test'`);
    ownerId = owner.rows[0].id;
    await db.query(
      `INSERT INTO documents (id, owner_id, slug, title)
       VALUES ($1, $2, $3, 'Shutdown Test')`,
      [testDocId, ownerId, `shutdown-test-${Date.now()}`]
    );
    await db.query(
      `INSERT INTO document_members (document_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
      [testDocId, ownerId]
    );
  });

  afterAll(async () => {
    await db.query(`DELETE FROM documents WHERE id = $1`, [testDocId]);
  });

  it('T10.1: FlushAll flushes pending updates to PostgreSQL during shutdown', async () => {
    const room = await rooms.getOrCreate(testDocId);

    // Simulate typing updates into Y.Doc while room is active
    room.ydoc.getText('default').insert(0, 'Shutdown safety text from active typing session.');

    // Updates should be queued in pendingUpdates
    expect(room.pendingUpdates.length).toBeGreaterThan(0);

    // Simulate SIGTERM graceful shutdown flush
    await rooms.flushAll();

    // Pending updates should be completely cleared
    expect(room.pendingUpdates.length).toBe(0);

    // Verify updates exist in PostgreSQL database
    const res = await db.query(
      `SELECT count(*) as count FROM doc_updates WHERE document_id = $1`,
      [testDocId]
    );
    expect(parseInt(res.rows[0].count, 10)).toBeGreaterThan(0);
  });
});
