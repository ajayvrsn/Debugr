import pg, { type QueryResultRow } from 'pg';
import type { Config } from './env.ts';
import { log } from '../utils/log.ts';

export interface Database {
  query<T extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]): Promise<{ rows: T[] }>;
}

export function createPool(config: Config) {
  const host = new URL(config.DATABASE_URL).hostname;
  const supabase = host.endsWith('.supabase.co') || host.endsWith('.pooler.supabase.com');
  const pool = new pg.Pool({
    connectionString: config.DATABASE_URL,
    ssl: supabase ? { rejectUnauthorized: true } : undefined,
    max: config.DB_POOL_MAX,
    connectionTimeoutMillis: 4_000,
    idleTimeoutMillis: 10_000,
    query_timeout: 5_000,
    allowExitOnIdle: true,
  });
  pool.on('error', () => log('postgres.idle_error'));
  return pool;
}
