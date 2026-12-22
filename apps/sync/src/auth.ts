import { jwtVerify } from 'jose';
import pg from 'pg';
import dotenv from 'dotenv';
import path from 'path';
import type { Role } from '@marginalia/shared';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config();

const connectionString = process.env.DATABASE_URL || 'postgres://marg:marg@localhost:5434/marginalia';
export const db = new pg.Pool({ connectionString, max: 15 });
// An idle connection dropped by the database host must not crash the server
db.on('error', (err) => console.error('[DB] Idle connection lost:', err.message));

// No fallback: with a guessable default, anyone could forge a ticket naming any member's userId
const ticketSecretString = process.env.SOCKET_TICKET_SECRET;
if (!ticketSecretString) {
  throw new Error('SOCKET_TICKET_SECRET is required (see .env.example)');
}
const ticketSecret = new TextEncoder().encode(ticketSecretString);

// In-memory LRU set for burning single-use jti tokens (TechSpec §5.2)
class JtiLruCache {
  private cache = new Map<string, number>();
  private readonly maxAgeMs: number;

  constructor(maxAgeMs = 60000) {
    this.maxAgeMs = maxAgeMs;
  }

  public has(jti: string): boolean {
    this.sweep();
    return this.cache.has(jti);
  }

  public burn(jti: string): void {
    this.sweep();
    this.cache.set(jti, Date.now() + this.maxAgeMs);
  }

  private sweep(): void {
    const now = Date.now();
    for (const [jti, expiry] of this.cache.entries()) {
      if (now > expiry) {
        this.cache.delete(jti);
      }
    }
  }
}

export const burnedJtiCache = new JtiLruCache();

export interface VerifiedSocketAuth {
  userId: string;
  name: string;
  role: Role;
}

export async function verifySocketTicket(
  ticket: string,
  targetDocId: string
): Promise<{ auth: VerifiedSocketAuth | null; closeCode: number; reason: string }> {
  try {
    const { payload } = await jwtVerify(ticket, ticketSecret, {
      algorithms: ['HS256'],
    });

    const { jti, docId, userId, name, role } = payload as {
      jti?: string;
      docId?: string;
      userId?: string;
      name?: string;
      role?: Role;
    };

    if (!jti || !docId || !userId || !role) {
      return { auth: null, closeCode: 4401, reason: 'Malformed ticket payload' };
    }

    if (docId !== targetDocId) {
      return { auth: null, closeCode: 4403, reason: 'Ticket docId mismatch' };
    }

    // Replay prevention: check and burn jti
    if (burnedJtiCache.has(jti)) {
      return { auth: null, closeCode: 4401, reason: 'TICKET_REPLAYED' };
    }
    burnedJtiCache.burn(jti);

    // Verify role in database against active document members
    const { rows } = await db.query(
      `SELECT m.role
       FROM document_members m
       JOIN documents d ON d.id = m.document_id AND d.deleted_at IS NULL
       WHERE m.document_id = $1 AND m.user_id = $2`,
      [docId, userId]
    );

    if (rows.length === 0) {
      return { auth: null, closeCode: 4403, reason: 'No active membership' };
    }

    const currentRole = rows[0].role as Role;

    return {
      auth: {
        userId,
        name: name || 'Collaborator',
        role: currentRole,
      },
      closeCode: 1000,
      reason: 'OK',
    };
  } catch (err: any) {
    return { auth: null, closeCode: 4401, reason: 'TICKET_EXPIRED' };
  }
}
