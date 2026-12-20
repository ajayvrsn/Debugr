import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import createApp from '../../server/app.ts';
import { createUsage } from '../../server/modules/usage/usage.ts';
import {
  isolatedDb,
  mockGeminiBody,
  mockModelReport,
  mockPatchCode,
  testConfig,
  zipFixture,
} from '../fixtures/support.ts';

const origin = 'http://localhost:3000';
const sha = 'a'.repeat(40);
const blob = 'b'.repeat(40);
const tree = 'c'.repeat(40);
const subtree = 'd'.repeat(40);
const privateToken = 'github_pat_' + 'fixture'.repeat(5);
const code = mockPatchCode;
let malformed = false;
let pauseModel: Promise<unknown> | undefined;
let appUrl: string;
let server: Server;
let db: Awaited<ReturnType<typeof isolatedDb>>;
let googleCalls = 0;
let lastPrompt = '';
const googleUser = {
  id: 'isolated-google-id',
  name: 'Google User',
  email: 'google@example.test',
  verified_email: true,
};

const mockRequest: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  if (url.hostname === 'generativelanguage.googleapis.com') {
    lastPrompt = String(init?.body);
    await pauseModel;
    return mockGeminiBody(malformed ? { value: 'wrong schema' } : mockModelReport('app.ts'));
  }
  if (url.hostname === 'oauth2.googleapis.com') {
    googleCalls++;
    assert.ok(new URLSearchParams(String(init?.body)).has('code_verifier'));
    return Response.json({ access_token: 'isolated-access-token' });
  }
  if (url.hostname === 'www.googleapis.com') return Response.json(googleUser);
  assert.equal(url.hostname, 'api.github.com');
  if (url.pathname === '/repos/test/repo' || url.pathname === '/repos/test/private') {
    return Response.json({ private: url.pathname.endsWith('private'), default_branch: 'main' });
  }
  const base = url.pathname.startsWith('/repos/test/private/') ? '/repos/test/private' : '/repos/test/repo';
  if (base.endsWith('/private'))
    assert.equal(new Headers(init?.headers).get('Authorization'), `Bearer ${privateToken}`);
  if (url.pathname === `${base}/pulls`)
    return Response.json([{ number: 3, title: 'Review change', head: { sha } }]);
  if (url.pathname === `${base}/pulls/3`)
    return Response.json({ number: 3, title: 'Review change', head: { sha }, changed_files: 1 });
  if (url.pathname === `${base}/branches/main`)
    return Response.json({ commit: { sha, commit: { tree: { sha: tree } } } });
  if (url.pathname === `${base}/git/commits/${sha}`) return Response.json({ tree: { sha: tree } });
  if (url.pathname === `${base}/git/trees/${tree}` && !url.search) {
    return Response.json({
      truncated: false,
      tree: [{ path: 'src', mode: '040000', type: 'tree', sha: subtree }],
    });
  }
  if (
    [`${base}/git/trees/${sha}`, `${base}/git/trees/${tree}`, `${base}/git/trees/${subtree}`].includes(
      url.pathname,
    )
  )
    return Response.json({
      truncated: false,
      tree: [
        {
          path: url.pathname.endsWith(subtree) ? 'app.ts' : 'src/app.ts',
          mode: '100644',
          type: 'blob',
          sha: blob,
          size: Buffer.byteLength(code),
        },
      ],
    });
  if (url.pathname === `${base}/pulls/3/files`)
    return Response.json([
      { filename: 'src/app.ts', status: 'modified', patch: '@@ -1 +1 @@\n+var total = 2;' },
    ]);
  if (url.pathname === `${base}/git/blobs/${blob}`)
    return Response.json({
      size: Buffer.byteLength(code),
      encoding: 'base64',
      content: Buffer.from(code).toString('base64'),
    });
  return new Response(null, { status: 404 });
};

before(async () => {
  db = await isolatedDb();
  const app = createApp({
    config: testConfig({
      GOOGLE_CLIENT_ID: 'test-id',
      GOOGLE_CLIENT_SECRET: 'test-secret',
      REVIEW_DAILY_LIMIT: '4',
      GITHUB_PUBLIC_TOKEN: 'public-quota-test-token',
      ENABLE_GITHUB_AUTHORIZATION: 'true',
    }),
    db,
    request: mockRequest,
  });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  appUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (server)
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  await db?.close();
});

function send(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has('Origin')) headers.set('Origin', origin);
  if (!headers.has('X-Debugr-Request')) headers.set('X-Debugr-Request', '1');
  return fetch(appUrl + path, { ...init, headers, redirect: 'manual' });
}
function post(path: string, body: unknown, cookie?: string, extras?: Record<string, string>) {
  return send(path, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...extras },
  });
}
const review = (cookie: string, options = {}) =>
  post('/api/analyze', { fileName: 'app.ts', code, options }, cookie);
const cookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith('token='))
    ?.split(';')[0] ?? '';
async function register(name: string) {
  const result = await post('/api/auth/register', {
    name,
    email: `${name}@example.test`,
    password: 'test passphrase',
  });
  assert.equal(result.status, 200);
  return { cookie: cookieOf(result), user: (await result.json()).user };
}

test('registers, verifies credentials, invalidates sessions and rejects cross-origin and invalid tokens', async () => {
  const { cookie, user } = await register('session');
  assert.equal(
    (
      await db.query<{ password: string }>('SELECT password FROM users WHERE id = $1', [user.id])
    ).rows[0].password.startsWith('$2b$'),
    true,
  );
  const wrong = await post('/api/auth/login', { email: user.email, password: 'wrong' });
  assert.equal(wrong.status, 400);
  const login = await post('/api/auth/login', { email: user.email, password: 'test passphrase' });
  assert.match(login.headers.get('set-cookie') ?? '', /HttpOnly.*SameSite=Lax/i);
  assert.equal(
    (await send('/api/auth/me', { headers: { Cookie: cookie } }).then((result) => result.json())).user.id,
    user.id,
  );
  assert.equal(
    (await post('/api/auth/logout', {}, cookie, { Origin: 'https://elsewhere.invalid' })).status,
    403,
  );
  assert.equal((await post('/api/auth/logout', {}, cookie, { 'X-Debugr-Request': 'invalid' })).status, 403);
  assert.equal((await review('token=invalid')).status, 401);
  assert.equal((await post('/api/auth/logout', {}, cookie)).status, 200);
  assert.equal((await review(cookie)).status, 401);
});

test('checks OAuth state before exchanging a code and accepts a verified mock Google identity', async () => {
  async function flow() {
    const response = await send('/api/auth/external/url');
    const { url } = await response.json();
    const state = new URL(url).searchParams.get('state');
    return { state, cookie: response.headers.getSetCookie()[0].split(';')[0] };
  }
  const first = await flow();
  const invalid = await send('/auth/callback?code=mock&state=invalid', { headers: { Cookie: first.cookie } });
  assert.equal(invalid.headers.get('location'), '/?google_login=failed');
  assert.equal(googleCalls, 0);
  const second = await flow();
  const valid = await send(`/auth/callback?code=mock&state=${second.state}`, {
    headers: { Cookie: second.cookie },
  });
  assert.equal(valid.headers.get('location'), '/');
  assert.ok(cookieOf(valid));
});

test('handles review history ownership, deletion, Gemini output failure and session-bound quotas', async () => {
  const owner = await register('owner');
  const other = await register('other');
  const initial = await review(owner.cookie, { saveHistory: true });
  assert.equal(initial.status, 200);
  const report = await initial.json();
  assert.equal(report.ai.tokens, 123);
  assert.ok(report.historyId);
  assert.match(report.issues[0].refactoredCode, /^const total/);
  const path = `/api/reviews/${report.historyId}`;
  const saved = await send(path, { headers: { Cookie: owner.cookie } }).then((response) => response.json());
  assert.equal(saved.issues[0].refactoredCode, undefined);
  assert.equal(saved.issues[0].evidence, '');
  assert.equal((await send(path, { headers: { Cookie: other.cookie } })).status, 404);
  assert.equal((await send(path, { method: 'DELETE', headers: { Cookie: other.cookie } })).status, 404);
  assert.equal(
    (await send('/api/reviews', { headers: { Cookie: other.cookie } }).then((result) => result.json())).items
      .length,
    0,
  );
  assert.equal((await send(path, { method: 'DELETE', headers: { Cookie: owner.cookie } })).status, 204);
  assert.equal((await send(path, { headers: { Cookie: owner.cookie } })).status, 404);
  malformed = true;
  try {
    const result = await post(
      '/api/analyze',
      { fileName: 'app.ts', code: 'debugger;\nconst apiKey = "fake-credential-value";' },
      owner.cookie,
    );
    assert.equal(result.status, 200);
    assert.ok(!lastPrompt.includes('fake-credential-value'));
    const limited = await result.json();
    assert.equal(limited.ai.status, 'unavailable');
    assert.ok(limited.issues.some((issue: { rule: string }) => issue.rule === 'debugger'));
  } finally {
    malformed = false;
  }
  assert.equal((await review(owner.cookie)).status, 200);
  assert.equal((await review(owner.cookie)).status, 200);
  assert.equal((await review(owner.cookie)).status, 429);
  assert.equal((await review(other.cookie)).status, 200);
});

test('searches the signed-in user’s saved reviews before pagination', async () => {
  const owner = await register('searcher');
  const other = await register('outside');
  const first = await (await review(owner.cookie, { saveHistory: true })).json();
  const second = await (await review(owner.cookie, { saveHistory: true })).json();
  const list = async (query: string, cookie = owner.cookie) =>
    (await send('/api/reviews?' + query, { headers: { Cookie: cookie } })).json();
  const page = await list('q=APP.TS&limit=1');
  assert.equal(page.items[0].id, second.historyId);
  assert.equal(page.next, second.historyId);
  const rest = await list('q=APP.TS&limit=1&before=' + page.next);
  assert.equal(rest.items[0].id, first.historyId);
  assert.equal(rest.next, undefined);
  assert.equal((await list('q=block+scoping')).items.length, 2);
  assert.equal((await list('q=ANALYZE')).items.length, 2);
  assert.equal((await list('q=%25')).items.length, 0);
  assert.equal((await list('q=app.ts', other.cookie)).items.length, 0);
  assert.equal(
    (await send('/api/reviews?q=' + 'a'.repeat(121), { headers: { Cookie: owner.cookie } })).status,
    400,
  );
});

test('rejects concurrent review requests and atomically enforces shared usage windows', async () => {
  const { cookie } = await register('concurrent');
  let resume: () => void = () => undefined;
  pauseModel = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const first = review(cookie);
  try {
    for (let i = 0; i < 100 && !(await db.query('SELECT lease_id FROM review_leases')).rows.length; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal((await review(cookie)).status, 409);
  } finally {
    resume();
    pauseModel = undefined;
  }
  assert.equal((await first).status, 200);
  const usage = createUsage(db, testConfig().JWT_SECRET);
  const parallel = await Promise.allSettled(
    Array.from({ length: 12 }, () => usage.consume('test', 'one-user', 3, 900)),
  );
  assert.equal(parallel.filter((value) => value.status === 'fulfilled').length, 3);
});

test('imports ZIP and GitHub repositories and validates size and remote ownership limits', async () => {
  const { cookie } = await register('imports');
  const imported = await post('/api/repository/github', { url: 'https://github.com/test/repo' }, cookie);
  assert.equal(imported.status, 200);
  assert.equal((await imported.json()).files[0].path, 'src/app.ts');
  const directory = await post(
    '/api/repository/github',
    { url: 'https://github.com/test/repo', directory: 'src' },
    cookie,
  );
  assert.equal((await directory.json()).files[0].path, 'src/app.ts');
  const pulls = await post('/api/repository/pulls', { url: 'https://github.com/test/repo' }, cookie);
  assert.equal((await pulls.json())[0].number, 3);
  const pull = await post('/api/repository/github', { url: 'https://github.com/test/repo/pull/3' }, cookie);
  assert.equal((await pull.json()).files[0].changed, true);
  assert.equal(
    (await post('/api/repository/github', { url: 'https://github.com/test/private' }, cookie)).status,
    404,
  );
  const authorized = await post(
    '/api/repository/github',
    { url: 'https://github.com/test/private', token: privateToken },
    cookie,
  );
  assert.equal(authorized.status, 200);
  assert.equal((await authorized.json()).name, 'test/private');
  assert.equal(
    (await post('/api/repository/github', { url: 'https://example.invalid/test/repo' }, cookie)).status,
    400,
  );
  const archive = Uint8Array.from(zipFixture([{ name: 'repo/app.ts', text: code }]));
  const zip = await send('/api/repository/zip', {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/zip' },
    body: archive,
  });
  assert.equal(zip.status, 200);
  assert.equal((await zip.json()).files[0].path, 'app.ts');
  const oversize = await post('/api/analyze', { code: 'x'.repeat(3 * 1024 * 1024 + 1) }, cookie);
  assert.equal(oversize.status, 413);
});

test('login limits ignore spoofed forwarded IPs on a directly connected server', async () => {
  for (let index = 0; index < 30; index++) {
    const response = await post(
      '/api/auth/login',
      { email: `rate-${index}@example.test`, password: 'wrong' },
      undefined,
      { 'X-Forwarded-For': `192.0.2.${index + 1}` },
    );
    if (response.status === 429) {
      assert.ok(index > 20);
      return;
    }
    assert.equal(response.status, 400);
  }
  assert.fail('requests surpassed the direct-IP login limit');
});
