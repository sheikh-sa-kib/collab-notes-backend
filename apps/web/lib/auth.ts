import crypto from 'crypto';
import argon2 from 'argon2';
import { cookies } from 'next/headers';
import { query, queryOneOrNone } from './db';
import type { UserProfile } from '@marginalia/shared';

const SESSION_COOKIE_NAME = 'marg_session';
const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password);
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

export async function createSession(
  userId: string,
  userAgent?: string | null,
  ip?: string | null
): Promise<string> {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = sha256(token);
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  await query(
    `INSERT INTO sessions (user_id, token_hash, user_agent, ip, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, tokenHash, userAgent || null, ip || null, expiresAt]
  );

  return token;
}

export async function getSessionUser(token: string): Promise<UserProfile | null> {
  const tokenHash = sha256(token);

  const row = await queryOneOrNone<{
    id: string;
    email: string;
    name: string;
    color_seed: number;
    expires_at: Date;
    session_id: string;
  }>(
    `SELECT u.id, u.email, u.name, u.color_seed, s.expires_at, s.id as session_id
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > now()`,
    [tokenHash]
  );

  if (!row) {
    return null;
  }

  // Sliding renewal if less than 15 days remaining
  const remaining = new Date(row.expires_at).getTime() - Date.now();
  if (remaining < 15 * 24 * 60 * 60 * 1000) {
    const newExpiresAt = new Date(Date.now() + SESSION_DURATION_MS);
    await query(`UPDATE sessions SET expires_at = $1 WHERE id = $2`, [newExpiresAt, row.session_id]);
  }

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    colorSeed: row.color_seed,
  };
}

export async function revokeSession(token: string): Promise<void> {
  const tokenHash = sha256(token);
  await query(`UPDATE sessions SET revoked_at = now() WHERE token_hash = $1`, [tokenHash]);
}

export async function getAuthUser(): Promise<UserProfile | null> {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME);
  if (!sessionCookie?.value) {
    return null;
  }
  return getSessionUser(sessionCookie.value);
}

export { SESSION_COOKIE_NAME, SESSION_DURATION_MS };
