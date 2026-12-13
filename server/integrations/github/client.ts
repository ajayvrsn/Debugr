import { z } from 'zod';
import { AppError } from '../../utils/errors.ts';
import { limitedJson } from '../../utils/limitedJson.ts';

export const gitSha = z.string().regex(/^[0-9a-f]{40}$/);
const segment = /^(?!\.{1,2}$)[\w.-]{1,100}$/;

export function parseGitHubUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AppError(400, 'GITHUB_URL', 'Enter an HTTPS GitHub repository URL.');
  }
  const raw = /^https:\/\/github\.com\/([^/?#]+)\/([^/?#]+)(?:\/pull\/([1-9]\d{0,8}))?\/?$/i.exec(
    value.trim(),
  );
  const owner = raw?.[1] ?? '';
  const repository = (raw?.[2] ?? '').replace(/\.git$/i, '');
  if (url.origin !== 'https://github.com' || !segment.test(owner) || !segment.test(repository)) {
    throw new AppError(400, 'GITHUB_URL', 'Enter an HTTPS GitHub repository or pull request URL.');
  }
  return { owner, repository, number: raw?.[3] ? Number(raw[3]) : undefined };
}

export function gitHubClient(request: typeof fetch, token: string | undefined, signal: AbortSignal) {
  return async function get<T>(path: string, schema: z.ZodType<T>, maxBytes = 2 * 1024 * 1024) {
    try {
      const response = await request(`https://api.github.com${path}`, {
        signal,
        redirect: 'error',
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (
        response.status === 429 ||
        (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')
      ) {
        throw new AppError(429, 'GITHUB_LIMIT', 'GitHub request limit reached. Try again later.');
      }
      if ([401, 403, 404].includes(response.status))
        throw new AppError(
          404,
          'GITHUB_UNAVAILABLE',
          'GitHub repository or pull request is unavailable with the supplied access.',
        );
      if (!response.ok) throw new Error('GitHub response failed');
      return schema.parse(await limitedJson(response, maxBytes));
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        signal.aborted ? 504 : 502,
        'GITHUB_FAILED',
        'GitHub could not complete the import.',
      );
    }
  };
}
