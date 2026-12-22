import fs from 'fs';
import path from 'path';
import { pool } from '../lib/db';

const MIGRATIONS_DIR = path.resolve(__dirname, '../migrations');

async function ensureMigrationTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS _migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}

async function runUp() {
  await ensureMigrationTable();
  const files = fs.readdirSync(MIGRATIONS_DIR)
    .filter(f => f.endsWith('.sql'))
    .sort();

  const { rows: appliedRows } = await pool.query(`SELECT name FROM _migrations`);
  const appliedSet = new Set(appliedRows.map(r => r.name));

  for (const file of files) {
    if (appliedSet.has(file)) {
      continue;
    }
    console.log(`[MIGRATE UP] Applying ${file}...`);
    const content = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    const [upSql] = content.split('--- Down Migration ---');

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(upSql);
      await client.query(`INSERT INTO _migrations (name) VALUES ($1)`, [file]);
      await client.query('COMMIT');
      console.log(`[MIGRATE UP] Applied ${file}`);
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`[MIGRATE UP ERROR] Failed on ${file}:`, err);
      throw err;
    } finally {
      client.release();
    }
  }
}

async function runDown() {
  await ensureMigrationTable();
  const { rows: appliedRows } = await pool.query(
    `SELECT name FROM _migrations ORDER BY applied_at DESC, name DESC`
  );

  if (appliedRows.length === 0) {
    console.log('[MIGRATE DOWN] No migrations to revert.');
    return;
  }

  for (const row of appliedRows) {
    const file = row.name;
    const filePath = path.join(MIGRATIONS_DIR, file);
    if (!fs.existsSync(filePath)) {
      continue;
    }
    console.log(`[MIGRATE DOWN] Reverting ${file}...`);
    const content = fs.readFileSync(filePath, 'utf8');
    const parts = content.split('--- Down Migration ---');
    if (parts.length < 2) {
      console.warn(`[MIGRATE DOWN] No down script for ${file}, skipping SQL execution.`);
      await pool.query(`DELETE FROM _migrations WHERE name = $1`, [file]);
      continue;
    }
    const downSql = parts[1].trim();

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (downSql.trim().length > 0) {
        await client.query(downSql);
      }
      await client.query(`DELETE FROM _migrations WHERE name = $1`, [file]);
      await client.query('COMMIT');
      console.log(`[MIGRATE DOWN] Reverted ${file}`);
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`[MIGRATE DOWN ERROR] Failed on ${file}:`, err);
      throw err;
    } finally {
      client.release();
    }
  }
}

async function main() {
  const cmd = process.argv[2] || 'up';
  try {
    if (cmd === 'up') {
      await runUp();
    } else if (cmd === 'down') {
      await runDown();
    } else if (cmd === 'reset') {
      await runDown();
      await runUp();
    } else {
      console.error(`Unknown command: ${cmd}`);
      process.exit(1);
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
