import ignore from 'ignore';
import { getLanguage } from '../../../shared/files.ts';
import { limits, type RepositoryImport, type SourceFile } from '../../../shared/review.ts';
import { AppError } from '../../utils/errors.ts';

const ignoredDirectories = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.next',
  '.nuxt',
  'vendor',
  '.venv',
  '__pycache__',
  '.aws',
  '.ssh',
]);
const blockedNames =
  /^(?:\.env(?:\..*)?|\.envrc|\.dev\.vars(?:\..*)?|\.npmrc|\.pypirc|\.netrc|\.git-credentials|credentials(?:\..*)?|secrets(?:\..*)?|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?)$/i;
const excludedExtensions =
  /\.(?:zip|gz|tar|rar|7z|exe|dll|so|dylib|bin|pdf|png|jpe?g|gif|webp|ico|woff2?|ttf|mp[34]|mov|wasm|pem|key|pfx|p12|jks|keystore|map|lock)$/i;
const generatedNames =
  /^(?:package-lock\.json|pnpm-lock\.yaml|composer\.lock|go\.sum)$|(?:\.min\.[cm]?js|\.bundle\.js|\.generated\.[^.]+|\.tsbuildinfo)$/i;
const invalidPath = /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\\:]/;
const deviceName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

export function safePath(value: string) {
  if (
    value.length === 0 ||
    value.length > 240 ||
    invalidPath.test(value) ||
    value
      .split('/')
      .some((part) => !part || part === '.' || part === '..' || /[. ]$/.test(part) || deviceName.test(part))
  ) {
    throw new AppError(400, 'INVALID_PATH', 'A file contains an invalid repository path.');
  }
  return value;
}

export function excluded(path: string) {
  const parts = path.toLowerCase().split('/');
  const name = parts.pop() ?? '';
  return (
    parts.some((part) => ignoredDirectories.has(part)) ||
    ignoredDirectories.has(name) ||
    blockedNames.test(name) ||
    excludedExtensions.test(name) ||
    generatedNames.test(name)
  );
}

export function decodeText(data: Uint8Array) {
  if (data.byteLength > limits.fileBytes) return;
  try {
    const content = new TextDecoder('utf-8', { fatal: true }).decode(data);
    // Tabs, newlines and form feeds remain valid source formatting.
    if (
      /[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(content) ||
      /@generated|DO NOT EDIT.*generated/i.test(content.slice(0, 512))
    )
      return;
    return content;
  } catch {
    return;
  }
}

export function ignoredByRules(files: SourceFile[]) {
  const matchers = files
    .filter((file) => file.path.split('/').at(-1) === '.gitignore')
    .map((file) => {
      const root = file.path.slice(0, -'.gitignore'.length);
      return { root, matcher: ignore({ ignorecase: false }).add(file.content) };
    })
    .sort((a, b) => a.root.length - b.root.length);
  return (path: string) => {
    const parts = path.split('/');
    // Git cannot re-include a child of an excluded directory.
    return parts.some((_part, index) => {
      const relative = parts.slice(0, index + 1).join('/') + (index < parts.length - 1 ? '/' : '');
      let denied = false;
      for (const { root, matcher } of matchers) {
        if (!relative.startsWith(root) || relative === root) continue;
        const result = matcher.test(relative.slice(root.length));
        if (result.ignored) denied = true;
        if (result.unignored) denied = false;
      }
      return denied;
    });
  };
}

export function collectFiles<T extends SourceFile>(
  files: T[],
  result: Pick<RepositoryImport, 'name' | 'ref' | 'pullRequest'>,
  skipped: number,
): RepositoryImport {
  const ignored = ignoredByRules(files);
  const unique = new Set<string>();
  let bytes = 0;
  const selected: RepositoryImport['files'] = [];
  for (const file of files) {
    const size = Buffer.byteLength(file.content);
    if (
      excluded(file.path) ||
      ignored(file.path) ||
      unique.has(file.path.toLowerCase()) ||
      size + bytes > limits.workspaceBytes ||
      selected.length >= limits.files
    ) {
      skipped++;
      continue;
    }
    unique.add(file.path.toLowerCase());
    bytes += size;
    selected.push({ ...file, language: getLanguage(file.path) });
  }
  if (!selected.length)
    throw new AppError(400, 'NO_FILES', 'No supported text files were found within the import limits.');
  return { ...result, files: selected, skipped };
}
