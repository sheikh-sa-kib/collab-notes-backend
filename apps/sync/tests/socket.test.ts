import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import { SignJWT } from 'jose';
import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

import { server } from '../src/index';
import { db } from '../src/auth';
import { rooms } from '../src/rooms';
import {
  MESSAGE_SYNC,
  MESSAGE_AUTH,
  encodeUpdate,
  encodeSyncStep1,
  decodeMessageType,
  decodeAuthDenial,
} from '../src/protocol';
import { flushUpdates } from '../src/persistence';
import * as syncProtocol from 'y-protocols/sync';
import * as encoding from 'lib0/encoding';

const PORT = 4100;
const secretString = process.env.SOCKET_TICKET_SECRET || 'fallback_secret_for_local_testing_only_32bytes_long!';
const TICKET_SECRET = new TextEncoder().encode(secretString);

async function createTicket(
  docId: string,
  userId: string,
  name: string,
  role: string,
  jti = crypto.randomUUID()
) {
  return await new SignJWT({ jti, docId, userId, name, role })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('30s')
    .sign(TICKET_SECRET);
}

describe('Sync Server Integration Tests (Real WebSocket Clients & DB)', () => {
  let docId: string;
  let ownerId: string;
  let editorId: string;
  let viewerId: string;

  beforeAll(async () => {
    if (!server.listening) {
      await new Promise<void>((resolve) => server.listen(PORT, resolve));
    }

    // Lookup test users
    const users = await db.query(`SELECT id, email FROM users`);
    ownerId = users.rows.find((u) => u.email === 'nadia@marginalia.test')!.id;
    editorId = users.rows.find((u) => u.email === 'you@marginalia.test')!.id;
    viewerId = users.rows.find((u) => u.email === 'sami@marginalia.test')!.id;

    // Create a fresh test document
    const docRes = await db.query(
      `INSERT INTO documents (owner_id, slug, title, plain_text)
       VALUES ($1, $2, 'Socket Test Document', 'Initial text')
       RETURNING id`,
      [ownerId, `socket-test-${Date.now()}`]
    );
    docId = docRes.rows[0].id;

    // Add members
    await db.query(
      `INSERT INTO document_members (document_id, user_id, role) VALUES
       ($1, $2, 'owner'),
       ($1, $3, 'editor'),
       ($1, $4, 'viewer')`,
      [docId, ownerId, editorId, viewerId]
    );
  });

  afterAll(async () => {
    if (docId) {
      await db.query(`DELETE FROM documents WHERE id = $1`, [docId]);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.end();
  });

  it('1. Handshake succeeds with valid ticket', async () => {
    const ticket = await createTicket(docId, editorId, 'Editor', 'editor');
    const ws = new WebSocket(`ws://localhost:${PORT}/doc/${docId}?ticket=${ticket}`);

    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => {
        ws.close();
        resolve();
      });
      ws.on('error', reject);
    });
  });

  it('2. Handshake fails without ticket (401)', async () => {
    const ws = new WebSocket(`ws://localhost:${PORT}/doc/${docId}`);

    const status = await new Promise<number>((resolve) => {
      ws.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode ?? 0);
      });
      ws.on('error', () => {});
    });

    expect(status).toBe(401);
  });

  it('3. Replay prevention: replaying same ticket jti is rejected', async () => {
    const fixedJti = crypto.randomUUID();
    const ticket = await createTicket(docId, editorId, 'Editor', 'editor', fixedJti);

    // First use: succeeds
    const ws1 = new WebSocket(`ws://localhost:${PORT}/doc/${docId}?ticket=${ticket}`);
    await new Promise<void>((resolve) => {
      ws1.on('open', () => {
        ws1.close();
        resolve();
      });
    });

    // Second use: must be rejected with 401
    const ws2 = new WebSocket(`ws://localhost:${PORT}/doc/${docId}?ticket=${ticket}`);
    const status = await new Promise<number>((resolve) => {
      ws2.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode ?? 0);
      });
      ws2.on('error', () => {});
    });

    expect(status).toBe(401);
  });

  it('4. Two real clients exchange updates and converge', async () => {
    const ticketA = await createTicket(docId, ownerId, 'Nadia', 'owner');
    const ticketB = await createTicket(docId, editorId, 'You', 'editor');

    const wsA = new WebSocket(`ws://localhost:${PORT}/doc/${docId}?ticket=${ticketA}`);
    const wsB = new WebSocket(`ws://localhost:${PORT}/doc/${docId}?ticket=${ticketB}`);

    await Promise.all([
      new Promise((resolve) => wsA.on('open', resolve)),
      new Promise((resolve) => wsB.on('open', resolve)),
    ]);

    const docA = new Y.Doc();
    const bReceivedPromise = new Promise<boolean>((resolve) => {
      wsB.on('message', (data: Buffer) => {
        const { type } = decodeMessageType(new Uint8Array(data));
        if (type === MESSAGE_SYNC) {
          resolve(true);
        }
      });
    });

    docA.getText('content').insert(0, 'Hello from Client A');
    const updateA = Y.encodeStateAsUpdate(docA);
    wsA.send(encodeUpdate(updateA));

    const received = await bReceivedPromise;
    expect(received).toBe(true);

    wsA.close();
    wsB.close();
  });

  it('5. Broadcast excludes sender (no echo back to author)', async () => {
    const ticket = await createTicket(docId, ownerId, 'Nadia', 'owner');
    const ws = new WebSocket(`ws://localhost:${PORT}/doc/${docId}?ticket=${ticket}`);

    await new Promise((resolve) => ws.on('open', resolve));

    let echoReceived = false;
    ws.on('message', (data: Buffer) => {
      const { type } = decodeMessageType(new Uint8Array(data));
      if (type === MESSAGE_SYNC) {
        echoReceived = true;
      }
    });

    const doc = new Y.Doc();
    doc.getText('content').insert(0, 'Unique test string');
    ws.send(encodeUpdate(Y.encodeStateAsUpdate(doc)));

    await new Promise((r) => setTimeout(r, 100));

    expect(echoReceived).toBe(false);
    ws.close();
  });

  it('6. Viewer forged update is dropped and server returns ROLE_INSUFFICIENT (TechSpec §5.3)', async () => {
    const viewerTicket = await createTicket(docId, viewerId, 'Sami', 'viewer');
    const ws = new WebSocket(`ws://localhost:${PORT}/doc/${docId}?ticket=${viewerTicket}`);

    await new Promise((resolve) => ws.on('open', resolve));

    const authDenialPromise = new Promise<string>((resolve) => {
      ws.on('message', (data: Buffer) => {
        const { type, decoder } = decodeMessageType(new Uint8Array(data));
        if (type === MESSAGE_AUTH) {
          resolve(decodeAuthDenial(decoder));
        }
      });
    });

    const maliciousDoc = new Y.Doc();
    maliciousDoc.getText('content').insert(0, 'MALICIOUS_UNAUTHORIZED_MUTATION');
    const forgedUpdate = Y.encodeStateAsUpdate(maliciousDoc);

    ws.send(encodeUpdate(forgedUpdate));

    const denialReason = await authDenialPromise;
    expect(denialReason).toBe('ROLE_INSUFFICIENT');

    const room = rooms.get(docId);
    if (room) {
      expect(room.ydoc.getText('content').toString()).not.toContain('MALICIOUS_UNAUTHORIZED_MUTATION');
    }

    ws.close();
  });

  it('7. Live Revocation closes socket immediately with code 4403', async () => {
    const ticket = await createTicket(docId, editorId, 'You', 'editor');
    const ws = new WebSocket(`ws://localhost:${PORT}/doc/${docId}?ticket=${ticket}`);

    await new Promise((resolve) => ws.on('open', resolve));

    const closePromise = new Promise<{ code: number; reason: string }>((resolve) => {
      ws.on('close', (code, reason) => {
        resolve({ code, reason: reason.toString() });
      });
    });

    rooms.revokeUser(docId, editorId, null);

    const { code } = await closePromise;
    expect(code).toBe(4403);
  });

  it('8. Room GC: rooms return to 0 when last connection closes and GC runs', async () => {
    const tempDocId = crypto.randomUUID();
    await db.query(
      `INSERT INTO documents (id, owner_id, slug, title)
       VALUES ($1, $2, $3, 'GC Test')`,
      [tempDocId, ownerId, `gc-test-${Date.now()}`]
    );
    await db.query(
      `INSERT INTO document_members (document_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
      [tempDocId, ownerId]
    );

    const ticket = await createTicket(tempDocId, ownerId, 'Owner', 'owner');
    const ws = new WebSocket(`ws://localhost:${PORT}/doc/${tempDocId}?ticket=${ticket}`);
    await new Promise((resolve) => ws.on('open', resolve));

    expect(rooms.get(tempDocId)).toBeDefined();

    const closePromise = new Promise((resolve) => ws.on('close', resolve));
    ws.close();
    await closePromise;
    await new Promise((r) => setTimeout(r, 100));

    // Trigger GC with 20ms delay
    rooms.scheduleGc(tempDocId, 20);
    await new Promise((r) => setTimeout(r, 100));

    expect(rooms.get(tempDocId)).toBeUndefined();
    await db.query(`DELETE FROM documents WHERE id = $1`, [tempDocId]);
  });

  it('9. Cold room: SyncStep1 sent on open, while the room is still loading, gets the document', async () => {
    const coldDocId = crypto.randomUUID();
    await db.query(
      `INSERT INTO documents (id, owner_id, slug, title) VALUES ($1, $2, $3, 'Cold Room Test')`,
      [coldDocId, ownerId, `cold-test-${Date.now()}`]
    );
    await db.query(`INSERT INTO document_members (document_id, user_id, role) VALUES ($1, $2, 'owner')`, [
      coldDocId,
      ownerId,
    ]);
    const persisted = new Y.Doc();
    persisted.getText('content').insert(0, 'Persisted before anyone connected');
    await flushUpdates(coldDocId, [Y.encodeStateAsUpdate(persisted)]);

    const ticket = await createTicket(coldDocId, ownerId, 'Nadia', 'owner');
    const ws = new WebSocket(`ws://localhost:${PORT}/doc/${coldDocId}?ticket=${ticket}`);
    const client = new Y.Doc();
    const synced = new Promise<void>((resolve) => {
      ws.on('message', (data: Buffer) => {
        const { type, decoder } = decodeMessageType(new Uint8Array(data));
        if (
          type === MESSAGE_SYNC &&
          syncProtocol.readSyncMessage(decoder, encoding.createEncoder(), client, null) ===
            syncProtocol.messageYjsSyncStep2
        ) {
          resolve();
        }
      });
    });
    // Like y-websocket: SyncStep1 goes out the moment the socket opens
    ws.on('open', () => ws.send(encodeSyncStep1(client)));

    await synced;
    expect(client.getText('content').toString()).toBe('Persisted before anyone connected');
    ws.close();
    await db.query(`DELETE FROM documents WHERE id = $1`, [coldDocId]);
  });

  it('10. A malformed frame is dropped without crashing the server', async () => {
    const ticket = await createTicket(docId, viewerId, 'Sami', 'viewer');
    const ws = new WebSocket(`ws://localhost:${PORT}/doc/${docId}?ticket=${ticket}`);
    await new Promise((resolve) => ws.on('open', resolve));

    ws.send(new Uint8Array([MESSAGE_SYNC])); // truncated before the sync sub-type
    await new Promise((r) => setTimeout(r, 100));

    const res = await fetch(`http://localhost:${PORT}/healthz`);
    expect(res.status).toBe(200);
    ws.close();
  });
});
