import { readdir, readFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';
import { PGlite } from '@electric-sql/pglite';
import { loadConfig } from '../../server/config/env.ts';

export const testConfig = (overrides: NodeJS.ProcessEnv = {}) =>
  loadConfig({
    DATABASE_URL: 'postgresql://isolated:isolated@localhost/isolated',
    JWT_SECRET: 'isolated-test-signing-secret-with-32-bytes',
    GEMINI_API_KEY: 'isolated-gemini-key',
    GEMINI_MODEL: 'mock-model',
    ...overrides,
  });

export async function isolatedDb() {
  const db = new PGlite();
  const dir = new URL('../../database/migrations/', import.meta.url);
  for (const migration of (await readdir(dir)).sort())
    await db.exec(await readFile(new URL(migration, dir), 'utf8'));
  return db;
}

export const mockPatchCode = 'var total = 2;\nconsole.log(total);';
export const mockModelReport = (path: string) => ({
  summary: 'The declaration can use block scoping.',
  overallScore: 94,
  issues: [
    {
      path,
      line: 1,
      endLine: 1,
      type: 'style',
      severity: 'low',
      message: 'Prefer block scoping for the declaration.',
      suggestion: 'Declare total with const.',
      patch: { startLine: 1, endLine: 1, original: 'var total = 2;', replacement: 'const total = 2;' },
    },
  ],
});

export const mockGeminiBody = (value: unknown) =>
  Response.json({
    candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }],
    usageMetadata: { totalTokenCount: 123 },
  });

export function zipFixture(files: { name: string; text: string; mode?: number }[]) {
  const data: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const content = Buffer.from(file.text);
    const local = Buffer.alloc(30);
    const central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc32(content), 14);
    local.writeUInt32LE(content.length, 18);
    local.writeUInt32LE(content.length, 22);
    local.writeUInt16LE(name.length, 26);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(0x314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc32(content), 16);
    central.writeUInt32LE(content.length, 20);
    central.writeUInt32LE(content.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((file.mode ?? 0o100644) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    data.push(local, name, content);
    directory.push(central, name);
    offset += local.length + name.length + content.length;
  }
  const entries = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(entries.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...data, entries, end]);
}
