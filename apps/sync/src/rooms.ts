import { Room } from './room';
import { metrics } from './metrics';
import { encodeAuthDenial } from './protocol';
import type { Role } from '@marginalia/shared';

const MAX_ROOMS_PER_SERVER = 500;
const ROOM_GC_DELAY_MS = parseInt(process.env.ROOM_GC_DELAY_MS || '30000', 10);

export class RoomRegistry {
  private rooms = new Map<string, Room>();

  public async getOrCreate(docId: string): Promise<Room> {
    const existing = this.rooms.get(docId);
    if (existing) {
      // Cancel GC if room is being re-opened
      if (existing.gcTimer) {
        clearTimeout(existing.gcTimer);
        existing.gcTimer = null;
      }
      // Another connection may still be loading this room from Postgres. An unloaded room
      // answers SyncStep1 with an empty document, and the client "syncs" to nothing.
      await existing.ready;
      return existing;
    }

    if (this.rooms.size >= MAX_ROOMS_PER_SERVER) {
      throw new Error('SERVER_ROOM_LIMIT_REACHED');
    }

    const room = new Room(docId);
    this.rooms.set(docId, room);
    metrics.roomsActive++;

    room.ready = room.init();
    try {
      await room.ready;
    } catch (err) {
      // Never cache a room whose state failed to load
      this.rooms.delete(docId);
      metrics.roomsActive = Math.max(0, metrics.roomsActive - 1);
      room.destroy();
      throw err;
    }
    return room;
  }

  public get(docId: string): Room | undefined {
    return this.rooms.get(docId);
  }

  public scheduleGc(docId: string, delayMs = ROOM_GC_DELAY_MS): void {
    const room = this.rooms.get(docId);
    if (!room || room.conns.size > 0) return;

    if (room.gcTimer) clearTimeout(room.gcTimer);

    room.gcTimer = setTimeout(async () => {
      room.gcTimer = null;
      try {
        // Edits put back by a failed flush live only in memory; never destroy them
        await room.flush();
      } catch {
        if (room.conns.size === 0) this.scheduleGc(docId, delayMs);
        return;
      }
      if (room.conns.size === 0 && this.rooms.get(docId) === room) {
        console.log(`[ROOM GC] Collecting empty room for doc ${docId}`);
        room.destroy();
        this.rooms.delete(docId);
        metrics.roomsActive = Math.max(0, metrics.roomsActive - 1);
        metrics.roomGcTotal++;
      }
    }, delayMs);
  }

  public revokeUser(docId: string, userId: string, newRole: Role | null): { closed: number; downgraded: number } {
    const room = this.rooms.get(docId);
    if (!room) return { closed: 0, downgraded: 0 };

    let closed = 0;
    let downgraded = 0;

    for (const [ws, meta] of room.conns.entries()) {
      if (meta.userId === userId) {
        if (!newRole) {
          // Access revoked completely
          ws.send(encodeAuthDenial('ACCESS_REVOKED'));
          ws.close(4403, 'Access revoked');
          room.removeConnection(ws);
          closed++;
        } else {
          // Downgrade role in place
          meta.role = newRole;
          ws.send(encodeAuthDenial(`ROLE_CHANGED:${newRole}`));
          downgraded++;
        }
      }
    }

    if (room.conns.size === 0) {
      this.scheduleGc(docId);
    }

    return { closed, downgraded };
  }

  public getDebugInfo() {
    const list: any[] = [];
    for (const [docId, room] of this.rooms.entries()) {
      list.push({
        docId,
        connectionsCount: room.conns.size,
        pendingUpdatesCount: room.pendingUpdates.length,
        hasGcTimer: room.gcTimer !== null,
        users: Array.from(room.conns.values()).map((c) => ({
          userId: c.userId,
          name: c.name,
          role: c.role,
        })),
      });
    }
    return {
      roomsActive: this.rooms.size,
      rooms: list,
    };
  }

  public async flushAll(): Promise<void> {
    // One failing room must not stop the rest from flushing on shutdown
    const results = await Promise.allSettled(Array.from(this.rooms.values(), (room) => room.flush()));
    const failed = results.filter((r) => r.status === 'rejected').length;
    if (failed > 0) {
      throw new Error(`${failed} room(s) failed to flush`);
    }
  }
}

export const rooms = new RoomRegistry();
