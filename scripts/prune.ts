import 'dotenv/config';
import { createPool } from '../server/config/database.ts';
import { loadConfig } from '../server/config/env.ts';

const pool = createPool(loadConfig());
try {
  const tables = ['auth_sessions', 'usage_records', 'review_leases', 'reviews'] as const;
  for (const table of tables) {
    // The database clock determines expiry, and each invocation bounds each table's cleanup work.
    const result = await pool.query(`
      DELETE FROM ${table} WHERE ctid IN (
        SELECT ctid FROM ${table} WHERE expires_at <= NOW() ORDER BY expires_at LIMIT 5000
      )
    `);
    console.info(JSON.stringify({ event: 'database.pruned', table, rows: result.rowCount }));
  }
} catch {
  throw new Error('Database cleanup failed.');
} finally {
  await pool.end();
}
