import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import pg from 'pg';
import { createUsage } from '../../server/modules/usage/usage.ts';

const connectionString = process.env.TEST_DATABASE_URL;
test(
  'PostgreSQL enforces quotas and review leases across independent application pools',
  {
    skip: connectionString ? false : 'Set TEST_DATABASE_URL to a disposable PostgreSQL database.',
  },
  async () => {
    const schema = `debugr_test_${randomBytes(8).toString('hex')}`;
    const admin = new pg.Pool({ connectionString, max: 1 });
    const options = { connectionString, options: `-c search_path=${schema}`, max: 2 };
    const poolA = new pg.Pool(options);
    const poolB = new pg.Pool(options);
    try {
      await admin.query(`CREATE SCHEMA ${schema}`);
      const existing = await poolA.query<{ id: number }>(`
      CREATE TABLE users (
        id SERIAL PRIMARY KEY, name VARCHAR(255) NOT NULL, email VARCHAR(255) UNIQUE NOT NULL,
        password VARCHAR(255), google_id VARCHAR(255) UNIQUE, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
      assert.equal(existing.command, 'CREATE');
      await poolA.query("INSERT INTO users (name, email) VALUES ('Before upgrade', 'legacy@example.test')");
      const migrations = new URL('../../database/migrations/', import.meta.url);
      for (const file of (await readdir(migrations)).sort())
        await poolA.query(await readFile(new URL(file, migrations), 'utf8'));
      assert.equal(
        (await poolB.query("SELECT name FROM users WHERE email = 'legacy@example.test'")).rows[0].name,
        'Before upgrade',
      );
      const usageA = createUsage(poolA, 'isolated-concurrency-test-key');
      const usageB = createUsage(poolB, 'isolated-concurrency-test-key');
      const quota = await Promise.allSettled(
        Array.from({ length: 24 }, (_, index) =>
          (index % 2 ? usageA : usageB).consume('review-test', 'user-one', 5, 3600),
        ),
      );
      assert.equal(quota.filter((outcome) => outcome.status === 'fulfilled').length, 5);
      assert.equal(
        quota.filter((outcome) => outcome.status === 'rejected' && outcome.reason?.status === 429).length,
        19,
      );
      const leases = await Promise.allSettled([usageA.acquireReview(1), usageB.acquireReview(1)]);
      const winner = leases.find((outcome) => outcome.status === 'fulfilled');
      assert.equal(
        leases.filter((outcome) => outcome.status === 'rejected' && outcome.reason?.status === 409).length,
        1,
      );
      await winner?.value();
      await (
        await usageB.acquireReview(1)
      )();
    } finally {
      await Promise.all([poolA.end(), poolB.end()]);
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).finally(() => admin.end());
    }
  },
);
