import type { HistoryEntry, ReviewMode, ReviewResult } from '../../../shared/review.ts';
import type { Database } from '../../config/database.ts';

export function createHistory(db: Database) {
  return {
    async save(userId: number, mode: ReviewMode, result: ReviewResult, days: number) {
      const issues = result.issues.map(
        ({ evidence: _evidence, patch: _patch, refactoredCode: _source, ...issue }) => ({
          ...issue,
          evidence: '',
        }),
      );
      const report = { ...result, issues };
      return (
        await db.query<{ id: number }>(
          `
        INSERT INTO reviews (user_id, mode, report, expires_at)
        VALUES ($1, $2, $3, NOW() + $4::integer * INTERVAL '1 day') RETURNING id
      `,
          [userId, mode, JSON.stringify(report), days],
        )
      ).rows[0].id;
    },
    async list(userId: number, before: number | null, limit: number, search = '') {
      const { rows } = await db.query<HistoryEntry>(
        `
        SELECT id, created_at AS "createdAt", mode, report->>'summary' AS summary,
        jsonb_array_length(report->'issues') AS count
        FROM reviews WHERE user_id = $1 AND expires_at > NOW() AND ($2::integer IS NULL OR id < $2)
        AND (
          $4::text = '' OR strpos(lower(mode), lower($4)) > 0
          OR strpos(lower(report->>'summary'), lower($4)) > 0
          OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(report->'issues') AS finding
            WHERE strpos(lower(finding->>'path'), lower($4)) > 0
          )
        )
        ORDER BY id DESC LIMIT $3
      `,
        [userId, before, limit + 1, search],
      );
      const items = rows.slice(0, limit);
      return { items, next: rows.length > limit ? items.at(-1)?.id : undefined };
    },
    async get(userId: number, id: number) {
      return (
        await db.query<{ report: ReviewResult }>(
          'SELECT report FROM reviews WHERE id = $1 AND user_id = $2 AND expires_at > NOW()',
          [id, userId],
        )
      ).rows[0]?.report;
    },
    async delete(userId: number, id: number) {
      return (
        (await db.query('DELETE FROM reviews WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId])).rows
          .length > 0
      );
    },
  };
}
