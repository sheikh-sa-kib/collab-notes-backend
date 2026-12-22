import { WebSocket } from 'ws';
import * as Y from 'yjs';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { canWrite, type Role, AwarenessUserSchema } from '@marginalia/shared';
import {
  MESSAGE_SYNC,
  MESSAGE_AWARENESS,
  MESSAGE_AUTH,
  MESSAGE_QUERY_AWARENESS,
  encodeSyncStep1,
  encodeSyncStep2,
  encodeUpdate,
  encodeAwareness,
  encodeAuthDenial,
  decodeMessageType,
} from './protocol';
import { loadDocumentState, flushUpdates, maybeCompact } from './persistence';
import { metrics } from './metrics';

export interface ConnectionMeta {
  userId: string;
  name: string;
  role: Role;
  updateCountSec: number;
  secWindow: number;
  strikes: number;
  awarenessCountSec: number;
  clientIds: Set<number>;
}

const DEBOUNCE_MS = parseInt(process.env.PERSIST_DEBOUNCE_MS || '2000', 10);
const MAX_STALE_MS = parseInt(process.env.PERSIST_MAX_STALE_MS || '30000', 10);
const MAX_DOC_BYTES = parseInt(process.env.MAX_DOC_BYTES || '5242880', 10); // 5MB guardrail
const MAX_UPDATES_PER_SEC = parseInt(process.env.MAX_UPDATES_PER_SEC || '200', 10);

const logFlushError = (err: unknown) => console.error('[ROOM FLUSH ERROR]', err);

export class Room {
  public docId: string;
  public ydoc: Y.Doc;
  public awareness: awarenessProtocol.Awareness;
  public conns = new Map<WebSocket, ConnectionMeta>();
  public pendingUpdates: Uint8Array[] = [];
  public lastFlushTime = Date.now();
  public flushTimer: NodeJS.Timeout | null = null;
  public gcTimer: NodeJS.Timeout | null = null;
  public isDestroyed = false;
  public ready: Promise<void> = Promise.resolve(); // set by RoomRegistry while loading
  // Flushes run one at a time. Schema §3.6 assumes flushes of a room are serialized; without
  // this a debounce flush and a burst flush can compact concurrently and commit the older
  // snapshot last, after the newer pass already deleted the updates it lacks.
  private flushChain: Promise<void> = Promise.resolve();

  constructor(docId: string) {
    this.docId = docId;
    this.ydoc = new Y.Doc();
    this.awareness = new awarenessProtocol.Awareness(this.ydoc);

    // Bounded debounced persistence observer (TechSpec §6.2)
    this.ydoc.on('update', (update: Uint8Array, origin: any) => {
      if (origin === 'persistence') return; // Do not persist updates loaded from db

      this.pendingUpdates.push(update);

      // 1. Burst cap: flush immediately if >100 pending
      if (this.pendingUpdates.length >= 100) {
        this.flush().catch(logFlushError);
        return;
      }

      // 2. Max staleness: flush if older than 30s
      if (Date.now() - this.lastFlushTime >= MAX_STALE_MS) {
        this.flush().catch(logFlushError);
        return;
      }

      // 3. Idle debounce: 2s idle
      if (this.flushTimer) clearTimeout(this.flushTimer);
      this.flushTimer = setTimeout(() => {
        this.flush().catch(logFlushError);
      }, DEBOUNCE_MS);
    });

    // Awareness broadcast observer (T6.3: sanitize names, length cap, valid colors)
    this.awareness.on('update', ({ added, updated, removed }: any, origin: any) => {
      const changedClients = added.concat(updated).concat(removed);

      for (const clientId of added.concat(updated)) {
        const state = this.awareness.getStates().get(clientId) as any;
        if (state && typeof state === 'object' && state.user) {
          if (typeof state.user.name === 'string') {
            state.user.name = state.user.name
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;')
              .replace(/'/g, '&#039;')
              .slice(0, 60);
          }
          if (typeof state.user.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(state.user.color)) {
            state.user.color = '#1F7A5C';
          }
        }
      }

      const msg = encodeAwareness(this.awareness, changedClients);
      metrics.awarenessMsgsTotal++;

      // Broadcast awareness excluding origin socket
      for (const [ws] of this.conns.entries()) {
        if (ws !== origin && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(msg);
          } catch {}
        }
      }
    });
  }

  public async init(): Promise<void> {
    await loadDocumentState(this.docId, this.ydoc);
  }

  public addConnection(ws: WebSocket, meta: { userId: string; name: string; role: Role }): void {
    // Cancel GC timer if active
    if (this.gcTimer) {
      clearTimeout(this.gcTimer);
      this.gcTimer = null;
    }

    // Rate limiting: cap connections per user per doc to 5 (TechSpec §10)
    const userConns: WebSocket[] = [];
    for (const [conn, cMeta] of this.conns.entries()) {
      if (cMeta.userId === meta.userId) {
        userConns.push(conn);
      }
    }
    if (userConns.length >= 5) {
      const oldest = userConns[0];
      oldest.close(4429, 'Max concurrent connections per user exceeded');
      this.removeConnection(oldest);
    }

    const connMeta: ConnectionMeta = {
      userId: meta.userId,
      name: meta.name,
      role: meta.role,
      updateCountSec: 0,
      secWindow: Date.now(),
      strikes: 0,
      awarenessCountSec: 0,
      clientIds: new Set<number>(),
    };

    this.conns.set(ws, connMeta);
    metrics.connectionsActive++;

    // 1. Send SyncStep1 (server state vector)
    try {
      ws.send(encodeSyncStep1(this.ydoc));
    } catch {}

    // 2. Send current awareness states
    const awarenessStates = this.awareness.getStates();
    if (awarenessStates.size > 0) {
      const clientIds = Array.from(awarenessStates.keys());
      try {
        ws.send(encodeAwareness(this.awareness, clientIds));
      } catch {}
    }
  }

  public removeConnection(ws: WebSocket): void {
    const meta = this.conns.get(ws);
    if (!meta) return;

    this.conns.delete(ws);
    metrics.connectionsActive = Math.max(0, metrics.connectionsActive - 1);

    // Clean up awareness states for this connection to prevent ghost cursors (T6.6)
    if (meta.clientIds.size > 0) {
      awarenessProtocol.removeAwarenessStates(this.awareness, Array.from(meta.clientIds), 'disconnect');
    }

    // If room is empty, flush immediately and schedule GC
    if (this.conns.size === 0) {
      this.flush().catch(logFlushError);
    }
  }

  public async handleMessage(ws: WebSocket, data: Uint8Array): Promise<void> {
    const meta = this.conns.get(ws);
    if (!meta) return;

    // TechSpec §10: 256KB per message guard
    if (data.byteLength > 256 * 1024) {
      ws.close(1009, 'Message exceeds 256KB cap');
      return;
    }

    // Rate Limiting per connection (200 upd/s sustained)
    const now = Date.now();
    if (now - meta.secWindow >= 1000) {
      meta.secWindow = now;
      meta.updateCountSec = 0;
      meta.awarenessCountSec = 0;
    }

    const { type, decoder } = decodeMessageType(data);

    if (type === MESSAGE_SYNC) {
      meta.updateCountSec++;
      if (meta.updateCountSec > MAX_UPDATES_PER_SEC) {
        meta.strikes++;
        ws.send(encodeAuthDenial('RATE_LIMITED'));
        if (meta.strikes >= 3) {
          ws.close(4429, 'Rate limit exceeded: 3 strikes');
        }
        return;
      }

      const syncType = decoding.readVarUint(decoder);

      if (syncType === syncProtocol.messageYjsSyncStep1) {
        // Client requests missing updates
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        syncProtocol.writeSyncStep2(encoder, this.ydoc, decoding.readVarUint8Array(decoder));
        if (encoding.length(encoder) > 1) {
          ws.send(encoding.toUint8Array(encoder));
        }
      } else if (
        syncType === syncProtocol.messageYjsSyncStep2 ||
        syncType === syncProtocol.messageYjsUpdate
      ) {
        // PERMISSION ENFORCEMENT AT THE SOCKET LAYER (Rules.md Law 4 & TechSpec §5.1)
        if (!canWrite(meta.role)) {
          metrics.authDenialsTotal++;
          ws.send(encodeAuthDenial('ROLE_INSUFFICIENT'));
          return; // DROP MESSAGE — NEVER BROADCAST, NEVER APPLY
        }

        const updatePayload = decoding.readVarUint8Array(decoder);

        // Document state size guardrail (5MB limit)
        const approxSize = Y.encodeStateAsUpdate(this.ydoc).byteLength;
        if (approxSize > MAX_DOC_BYTES) {
          ws.send(encodeAuthDenial('DOC_TOO_LARGE'));
          return;
        }

        metrics.updatesReceivedTotal++;

        // Apply update to room ydoc with origin = ws connection
        Y.applyUpdate(this.ydoc, updatePayload, ws);

        // Broadcast update to all other connections in the room
        const broadcastMsg = encodeUpdate(updatePayload);
        for (const [clientWs] of this.conns.entries()) {
          if (clientWs !== ws && clientWs.readyState === WebSocket.OPEN) {
            try {
              clientWs.send(broadcastMsg);
              metrics.updatesBroadcastTotal++;
            } catch {}
          }
        }
      }
    } else if (type === MESSAGE_AWARENESS) {
      // Awareness rate limit (20/s)
      meta.awarenessCountSec++;
      if (meta.awarenessCountSec > 20) {
        return; // drop excess awareness frames silently
      }

      const rawAwarenessUpdate = decoding.readVarUint8Array(decoder);

      // Server-side validate awareness (TechSpec §9, Rules §3)
      // Discard malformed payloads to avoid client-side XSS
      try {
        awarenessProtocol.applyAwarenessUpdate(this.awareness, rawAwarenessUpdate, ws);
        // Track client IDs associated with this connection
        this.awareness.getStates().forEach((state: any, clientId: number) => {
          if (state?.user?.id === meta.userId) {
            meta.clientIds.add(clientId);
          }
        });
      } catch {
        // invalid awareness update ignored
      }
    } else if (type === MESSAGE_QUERY_AWARENESS) {
      const awarenessStates = this.awareness.getStates();
      if (awarenessStates.size > 0) {
        const clientIds = Array.from(awarenessStates.keys());
        ws.send(encodeAwareness(this.awareness, clientIds));
      }
    }
  }

  public flush(): Promise<void> {
    const run = this.flushChain.then(() => this.flushNow());
    this.flushChain = run.catch(() => {});
    return run;
  }

  private async flushNow(): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    if (this.pendingUpdates.length === 0) return;

    const updatesToFlush = this.pendingUpdates;
    this.pendingUpdates = [];
    this.lastFlushTime = Date.now();

    try {
      await flushUpdates(this.docId, updatesToFlush);
    } catch (err) {
      // Keep the edits for the next flush (debounce, disconnect, GC or shutdown retry)
      this.pendingUpdates = updatesToFlush.concat(this.pendingUpdates);
      throw err;
    }
    metrics.bytesPersistedTotal += updatesToFlush.reduce((acc, u) => acc + u.byteLength, 0);

    // Check compaction trigger (200 updates or 512KB)
    const compacted = await maybeCompact(this.docId, this.ydoc);
    if (compacted) {
      metrics.compactionsTotal++;
    }
  }

  public destroy(): void {
    if (this.isDestroyed) return;
    this.isDestroyed = true;

    if (this.flushTimer) clearTimeout(this.flushTimer);
    if (this.gcTimer) clearTimeout(this.gcTimer);

    this.awareness.destroy();
    this.ydoc.destroy();
  }
}
