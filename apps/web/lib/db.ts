import pg from 'pg';
import dotenv from 'dotenv';
import path from 'path';

// Load environment variables from root .env if not loaded
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config();

const connectionString = process.env.DATABASE_URL || 'postgres://marg:marg@localhost:5434/marginalia';

export const pool = new pg.Pool({
  connectionString,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('[DB] Unexpected error on idle client:', err);
});

export async function query<T = any>(text: string, params: any[] = []): Promise<T[]> {
  const start = Date.now();
  const res = await pool.query(text, params);
  const duration = Date.now() - start;
  if (process.env.DEBUG_SQL === 'true') {
    console.log('[SQL]', { text, params, duration, rows: res.rowCount });
  }
  return res.rows;
}

export async function queryOne<T = any>(text: string, params: any[] = []): Promise<T> {
  const rows = await query<T>(text, params);
  if (rows.length === 0) {
    throw new Error(`Expected at least one row, got 0 for query: ${text}`);
  }
  return rows[0];
}

export async function queryOneOrNone<T = any>(text: string, params: any[] = []): Promise<T | null> {
  const rows = await query<T>(text, params);
  if (rows.length === 0) {
    return null;
  }
  return rows[0];
}

export async function transaction<T>(callback: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
