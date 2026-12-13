import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReviewOptions } from '../../shared/review.ts';
import { reviewSchema } from '../../shared/schemas/review.ts';
import { parseModelReport } from '../../server/integrations/gemini/schema.ts';
import { buildGraph } from '../../server/modules/analysis/ast.ts';
import { retrieveContext } from '../../server/modules/analysis/context.ts';
import { redact } from '../../server/modules/analysis/secrets.ts';
import { prepareFiles, runPipeline } from '../../server/modules/review/pipeline.ts';
import { importZip } from '../../server/modules/repository/zip.ts';
import { parseGitHubUrl } from '../../server/integrations/github/client.ts';
import { mockModelReport, mockPatchCode, testConfig, zipFixture } from '../fixtures/support.ts';
import { addedLineRanges } from '../../shared/files.ts';

const signal = new AbortController().signal;
const options: ReviewOptions = { autoFix: false, deepDebug: true, saveHistory: false };

test('validates review shapes and production configuration', () => {
  assert.equal(
    reviewSchema.safeParse({ files: [{ path: 'a.js', content: 'x' }], options: { deepDebug: 'false' } })
      .success,
    false,
  );
  assert.equal(
    reviewSchema.safeParse({ code: 'x', fileName: 'a.js', files: [{ path: 'a.js', content: 'x' }] }).success,
    false,
  );
  assert.throws(() => testConfig({ VERCEL: '1', APP_URL: 'http://localhost:3000' }), /HTTPS/);
  assert.throws(() => testConfig({ GEMINI_MODEL: '../invalid' }), /GEMINI_MODEL/);
  assert.throws(() => parseModelReport('{ "summary": "invalid" }'));
});

test('redacts credentials and excludes sensitive files before context construction', () => {
  const credential = 'ghp_' + 'x'.repeat(32);
  const input = `const first = 1;\nconst apiKey = "${credential}";\nconst last = 2;`;
  assert.deepEqual(redact(input).lines, [2]);
  const files = prepareFiles(
    [
      { path: 'app.ts', content: input },
      { path: 'config/.env.local', content: 'VARIABLE=example' },
    ],
    ['app.ts'],
  );
  const context = retrieveContext(files.sanitized, buildGraph(files.sanitized), files.focus, 4000);
  assert.equal(context[0].endLine, 3);
  assert.match(context[0].content, /credential redacted/);
  assert.ok(!JSON.stringify(context).includes(credential));
  assert.equal(files.sanitized.size, 1);
});

test('extracts functions, imports, methods, exports and calls, then ranks related files', () => {
  const files = prepareFiles(
    [
      {
        path: 'src/a.ts',
        content: "import { convert } from './types.ts';\nexport class Entry { run() { return convert(1); } }",
      },
      { path: 'src/types.ts', content: 'export function convert(value: number) { return String(value); }' },
      { path: 'other.ts', content: 'export const safe = true;' },
      { path: 'tsconfig.json', content: '{}' },
    ],
    ['src/a.ts'],
  );
  const graph = buildGraph(files.sanitized);
  const parsed = graph.get('src/a.ts')!;
  assert.equal(parsed.dependencies[0].resolved, 'src/types.ts');
  assert.ok(parsed.references.some((item) => item.name === 'convert' && item.line === 2));
  assert.ok(parsed.symbols.some((item) => item.name === 'run' && item.kind === 'method'));
  assert.ok(parsed.exports.has('Entry'));
  const context = retrieveContext(files.sanitized, graph, files.focus, 4000);
  assert.deepEqual(
    context.map((item) => item.path),
    ['src/a.ts', 'src/types.ts', 'tsconfig.json'],
  );
  assert.ok(Buffer.byteLength(JSON.stringify(context)) <= 4000);
});

test('anchors edits, rejects invented locations and removes duplicate findings', async () => {
  const input = prepareFiles([{ path: 'app.ts', content: mockPatchCode }], ['app.ts']);
  const model = mockModelReport('app.ts');
  const first = model.issues[0];
  const gemini = async () => ({
    report: parseModelReport(
      JSON.stringify({
        ...model,
        issues: [
          first,
          first,
          { ...first, path: 'missing.ts' },
          { ...first, line: 90, endLine: 90 },
          { ...first, message: 'Another suggestion', patch: { ...first.patch, original: 'wrong text' } },
        ],
      }),
    ),
  });
  const result = await runPipeline(input, 'analyze', options, 4000, signal, 'fixture', gemini);
  assert.equal(result.issues.length, 2);
  assert.match(result.issues[0].refactoredCode ?? '', /^const total/);
  assert.equal(result.issues[1].refactoredCode, undefined);
  assert.equal(result.issues[0].verification, 'unverified');
});

test('detects cross-file missing exports and falls back for an unsupported language', async () => {
  const input = prepareFiles(
    [
      { path: 'main.ts', content: "import { parse } from './module';\nexport const result = parse('1');" },
      { path: 'module.ts', content: 'export const parseNumber = Number;' },
      { path: 'reader.py', content: 'print(2)' },
    ],
    ['main.ts', 'reader.py'],
  );
  const report = await runPipeline(input, 'debug', options, 4000, signal, 'fixture');
  assert.ok(
    report.issues.some((item) => item.rule === 'missing-export' && item.relatedPaths?.[0] === 'module.ts'),
  );
  assert.equal(report.analysis.parsed, 2);
});

test('resolves configured aliases and scopes pull request findings to added lines', async () => {
  const ranges = addedLineRanges('@@ -1,2 +1,3 @@\n dirname();\n+debugger;\n keep();', 3);
  assert.deepEqual(ranges, [{ startLine: 2, endLine: 2 }]);
  const input = prepareFiles(
    [
      { path: 'main.ts', content: "import { missing } from '@lib/file';\ndebugger;\nmissing();" },
      { path: 'types/file.ts', content: 'export const supported = true;' },
      { path: 'tsconfig.json', content: '{"compilerOptions":{"paths":{"@lib/*":["types/*"]}}}' },
    ],
    ['main.ts'],
    { 'main.ts': ranges },
  );
  assert.equal(buildGraph(input.sanitized).get('main.ts')?.dependencies[0].resolved, 'types/file.ts');
  const result = await runPipeline(input, 'analyze', options, 4000, signal, 'fixture');
  assert.deepEqual(
    result.issues.map((issue) => issue.rule),
    ['debugger'],
  );
});

test('rejects unsafe GitHub addresses and ZIP paths, links and sensitive entries', async () => {
  for (const url of [
    'https://example.invalid/team/repo',
    'https://github.com.evil.invalid/team/repo',
    'http://github.com/team/repo',
    'https://github.com/team/repo?ref=main',
    'https://github.com/team/../repo',
  ]) {
    assert.throws(() => parseGitHubUrl(url));
  }
  assert.deepEqual(parseGitHubUrl('https://github.com/team/repo/pull/12'), {
    owner: 'team',
    repository: 'repo',
    number: 12,
  });
  await assert.rejects(importZip(zipFixture([{ name: '../outside.ts', text: 'isolated fixture' }]), signal));
  await assert.rejects(
    importZip(zipFixture([{ name: 'link.js', text: 'target.js', mode: 0o120777 }]), signal),
  );
  const archive = zipFixture([
    { name: 'project/.gitignore', text: 'generated/\n' },
    { name: 'project/generated/app.ts', text: 'discard' },
    { name: 'project/.env', text: 'example' },
    { name: 'project/lib/app.ts', text: 'export const name = "debugr";' },
  ]);
  const result = await importZip(archive, signal);
  assert.ok(result.files.some((file) => file.path === 'lib/app.ts'));
  assert.ok(result.files.every((file) => !file.path.includes('generated') && !file.path.includes('.env')));
});
