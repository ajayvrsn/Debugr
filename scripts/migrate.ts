import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import { createPool } from '../server/config/database.ts';
import { loadConfig } from '../server/config/env.ts';

const config = loadConfig({
  ...process.env,
  DATABASE_URL: process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL,
});
const migrations = new URL('../database/migrations/', import.meta.url);
const pool = createPool(config);
try {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('debugr-schema-migrations'))");
    await client.query(
      'CREATE TABLE IF NOT EXISTS debugr_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())',
    );
    await client.query('ALTER TABLE debugr_migrations ENABLE ROW LEVEL SECURITY');
    const applied = new Set(
      (await client.query<{ name: string }>('SELECT name FROM debugr_migrations')).rows.map(
        (row) => row.name,
      ),
    );
    const pending = (await readdir(migrations))
      .filter((name) => /^\d+_[\w]+\.sql$/.test(name) && !applied.has(name))
      .sort();
    for (const name of pending) {
      await client.query(await readFile(new URL(name, migrations), 'utf8'));
      await client.query('INSERT INTO debugr_migrations (name) VALUES ($1)', [name]);
    }
    await client.query('COMMIT');
    console.info(pending.length ? `Applied ${pending.join(', ')}` : 'Database schema is up to date.');
  } catch {
    await client.query('ROLLBACK').catch(() => undefined);
    throw new Error('Database migration failed. No pending migrations were committed.');
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
