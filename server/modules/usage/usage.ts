import { createHmac, randomUUID } from 'node:crypto';
import type { Database } from '../../config/database.ts';
import { AppError } from '../../utils/errors.ts';

export function createUsage(db: Database, secret: string) {
  return {
    async consume(scope: string, subject: string, maximum: number, seconds: number) {
      const key = createHmac('sha256', secret).update(subject).digest('hex');
      const result = await db.query(
        `
        WITH clock AS (SELECT floor(extract(epoch FROM NOW()) / $4::integer)::bigint AS window_start)
        INSERT INTO usage_records (scope, subject_hash, window_start, hits, expires_at)
        SELECT $1, $2, window_start, 1, to_timestamp((window_start + 1) * $4::integer) FROM clock
        ON CONFLICT (scope, subject_hash, window_start)
        DO UPDATE SET hits = usage_records.hits + 1 WHERE usage_records.hits < $3::integer
        RETURNING hits
      `,
        [scope, key, maximum, seconds],
      );
      if (!result.rows.length)
        throw new AppError(429, 'LIMIT_REACHED', 'Request limit reached. Please try again later.');
    },
    async acquireReview(userId: number) {
      const id = randomUUID();
      const result = await db.query(
        `
        INSERT INTO review_leases (user_id, lease_id, expires_at) VALUES ($1, $2, NOW() + INTERVAL '70 seconds')
        ON CONFLICT (user_id) DO UPDATE SET lease_id = EXCLUDED.lease_id, expires_at = EXCLUDED.expires_at
        WHERE review_leases.expires_at <= NOW()
        RETURNING lease_id
      `,
        [userId, id],
      );
      if (!result.rows.length)
        throw new AppError(409, 'REVIEW_IN_PROGRESS', 'Wait for the current review to finish.');
      return () => db.query('DELETE FROM review_leases WHERE user_id = $1 AND lease_id = $2', [userId, id]);
    },
  };
}

export type Usage = ReturnType<typeof createUsage>;
