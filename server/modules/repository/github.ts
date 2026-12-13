import { z } from 'zod';
import { limits, type RepositoryImport, type SourceFile } from '../../../shared/review.ts';
import type { Config } from '../../config/env.ts';
import { gitHubClient, gitSha, parseGitHubUrl } from '../../integrations/github/client.ts';
import { AppError } from '../../utils/errors.ts';
import { collectFiles, decodeText, excluded, ignoredByRules, safePath } from './files.ts';

const token = z
  .string()
  .regex(/^github_pat_[\w]{20,240}$/)
  .optional();
export const githubInput = z.object({
  url: z.string().min(1).max(500),
  token,
  pull: z.number().int().min(1).max(999999999).optional(),
  directory: z.string().trim().min(1).max(180).optional(),
});
type Input = z.infer<typeof githubInput>;
const repoSchema = z.object({ private: z.boolean(), default_branch: z.string().min(1).max(255) });
const refSchema = z.object({
  commit: z.object({ sha: gitSha, commit: z.object({ tree: z.object({ sha: gitSha }) }) }),
});
const pullSchema = z.object({
  number: z.number().int().positive(),
  title: z.string().max(1024),
  head: z.object({ sha: gitSha }),
});
const treeSchema = z.object({
  truncated: z.boolean(),
  tree: z
    .array(
      z.object({
        path: z.string(),
        mode: z.string(),
        type: z.string(),
        sha: gitSha,
        size: z.number().int().nonnegative().optional(),
      }),
    )
    .max(12000),
});
const blobSchema = z.object({
  encoding: z.literal('base64'),
  size: z.number().int().nonnegative().max(limits.fileBytes),
  content: z.string().max(100000),
});
const changedSchema = z
  .array(z.object({ filename: z.string(), status: z.string(), patch: z.string().optional() }))
  .max(100);

async function mapBounded<T, U>(values: T[], fn: (value: T) => Promise<U>) {
  const result: U[] = [];
  for (let offset = 0; offset < values.length; offset += 4) {
    const batch = await Promise.allSettled(values.slice(offset, offset + 4).map(fn));
    for (const item of batch) {
      if (item.status === 'rejected') throw item.reason;
      result.push(item.value);
    }
  }
  return result;
}

export function createGitHub(config: Config, request: typeof fetch) {
  const authorization = config.ENABLE_GITHUB_AUTHORIZATION === 'true';
  const capabilities = {
    privateGitHub: authorization,
    pullRequests: !!config.GITHUB_PUBLIC_TOKEN,
  };

  async function connect(input: Input, disconnect: AbortSignal) {
    const { owner, repository, number } = parseGitHubUrl(input.url);
    if (input.token && !authorization)
      throw new AppError(403, 'GITHUB_AUTH_DISABLED', 'Authorized GitHub imports are disabled.');
    const signal = AbortSignal.any([disconnect, AbortSignal.timeout(20_000)]);
    const base = `/repos/${owner}/${repository}`;
    const get = gitHubClient(request, input.token ?? config.GITHUB_PUBLIC_TOKEN, signal);
    const metadata = await get(base, repoSchema);
    // A deployment token grants public API quota only, even if its owner gave it broader access.
    if (metadata.private && !input.token)
      throw new AppError(
        404,
        'GITHUB_UNAVAILABLE',
        'GitHub repository is unavailable with the supplied access.',
      );
    return { get, base, metadata, name: `${owner}/${repository}`, pull: input.pull ?? number };
  }

  function requirePullAccess(input: Input) {
    if (!input.token && !config.GITHUB_PUBLIC_TOKEN)
      throw new AppError(403, 'GITHUB_PR_DISABLED', 'Pull request review requires GitHub read credentials.');
  }

  return {
    capabilities,
    async pulls(input: Input, signal: AbortSignal) {
      requirePullAccess(input);
      const { get, base } = await connect(input, signal);
      return get(`${base}/pulls?state=open&per_page=30`, z.array(pullSchema).max(30));
    },
    async import(input: Input, signal: AbortSignal): Promise<RepositoryImport> {
      const parsed = parseGitHubUrl(input.url);
      if (input.pull ?? parsed.number) requirePullAccess(input);
      const directories = input.directory ? safePath(input.directory).split('/') : [];
      if (directories.length > 6 || (input.directory && excluded(input.directory))) {
        throw new AppError(400, 'GITHUB_DIRECTORY', 'Choose an allowed directory up to six levels deep.');
      }
      const { get, base, metadata, name, pull } = await connect(input, signal);
      const pr = pull
        ? await get(
            `${base}/pulls/${pull}`,
            pullSchema.extend({ changed_files: z.number().int().nonnegative() }),
          )
        : undefined;
      const commit = pr
        ? undefined
        : await get(`${base}/branches/${encodeURIComponent(metadata.default_branch)}`, refSchema);
      const prTree =
        pr &&
        (await get(`${base}/git/commits/${pr.head.sha}`, z.object({ tree: z.object({ sha: gitSha }) })));
      let treeId = prTree?.tree.sha ?? commit!.commit.commit.tree.sha;
      let prefix = '';
      const parentIgnores: z.infer<typeof treeSchema>['tree'] = [];
      for (const directory of directories) {
        const level = await get(`${base}/git/trees/${treeId}`, treeSchema);
        if (level.truncated)
          throw new AppError(413, 'GITHUB_TREE_LIMIT', 'A parent GitHub directory exceeds the tree limit.');
        const entry = level.tree.find((item) => item.path === directory && item.type === 'tree');
        if (!entry)
          throw new AppError(
            404,
            'GITHUB_DIRECTORY',
            'That directory does not exist in the selected repository snapshot.',
          );
        parentIgnores.push(
          ...level.tree
            .filter((item) => item.path === '.gitignore')
            .map((item) => ({ ...item, path: prefix + item.path })),
        );
        treeId = entry.sha;
        prefix += directory + '/';
      }
      const tree = await get(`${base}/git/trees/${treeId}?recursive=1`, treeSchema);
      if (tree.truncated)
        throw new AppError(
          413,
          'GITHUB_TREE_LIMIT',
          'The GitHub tree is incomplete. Upload a smaller ZIP archive.',
        );
      const changed = new Map(
        pr
          ? (await get(`${base}/pulls/${pr.number}/files?per_page=100`, changedSchema))
              .filter((file) => file.status !== 'removed')
              .map((file) => [file.filename, file.patch?.slice(0, 6000)])
          : [],
      );
      const candidates = [
        ...parentIgnores,
        ...tree.tree.map((item) => ({ ...item, path: prefix + item.path })),
      ].filter((entry) => {
        if (
          entry.type !== 'blob' ||
          !['100644', '100755'].includes(entry.mode) ||
          entry.size === undefined ||
          entry.size > limits.fileBytes ||
          excluded(entry.path)
        )
          return false;
        try {
          safePath(entry.path);
          return true;
        } catch {
          return false;
        }
      });
      async function load(entry: (typeof candidates)[number]) {
        const blob = await get(`${base}/git/blobs/${entry.sha}`, blobSchema, 130000);
        const bytes = Buffer.from(blob.content, 'base64');
        const content =
          blob.size === bytes.length && entry.size === bytes.length ? decodeText(bytes) : undefined;
        return content === undefined ? undefined : { path: entry.path, content };
      }
      const ignoreEntries = candidates.filter((entry) => entry.path.split('/').at(-1) === '.gitignore');
      if (ignoreEntries.length > 16)
        throw new AppError(
          413,
          'GITHUB_IGNORE_LIMIT',
          'The repository has too many ignore files for a bounded import.',
        );
      const ignoreFiles = (await mapBounded(ignoreEntries, load)).filter(
        (file): file is SourceFile => !!file,
      );
      const ignored = ignoredByRules(ignoreFiles);
      const ordered = candidates
        .filter((entry) => !ignored(entry.path) && entry.path.split('/').at(-1) !== '.gitignore')
        .sort(
          (a, b) =>
            Number(changed.has(b.path)) - Number(changed.has(a.path)) ||
            a.path.split('/').length - b.path.split('/').length ||
            a.path.localeCompare(b.path),
        );
      const selected: typeof candidates = [];
      let bytes = 0;
      for (const entry of ordered) {
        if (selected.length >= limits.files) break;
        if (bytes + (entry.size ?? 0) > limits.workspaceBytes) continue;
        bytes += entry.size ?? 0;
        selected.push(entry);
      }
      const loaded = (
        await mapBounded(selected, async (entry) => {
          const file = await load(entry);
          return file && { ...file, changed: changed.has(file.path), diff: changed.get(file.path) };
        })
      ).filter((file) => file !== undefined);
      return collectFiles(
        loaded,
        {
          name,
          ref: pr?.head.sha ?? commit!.commit.sha,
          pullRequest: pr && { number: pr.number, title: pr.title, changedFiles: pr.changed_files },
        },
        tree.tree.filter((entry) => entry.type === 'blob').length - loaded.length,
      );
    },
  };
}
