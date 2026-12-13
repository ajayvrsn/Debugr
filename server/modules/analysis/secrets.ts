import { sourceLines } from '../../../shared/files.ts';

const recognized =
  /(?:AIza[\w-]{35}|(?:AKIA|ASIA)[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[\w]{20,}|xox[baprs]-[\w-]{10,}|sk_(?:live|test)_[\w-]{10,}|sk-[\w-]{20,}|eyJ[\w-]{5,}\.[\w-]{8,}\.[\w-]{8,}|(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|https?):\/\/[^\s/@:]+:[^\s/@]+@)/i;
const named =
  /\b[\w-]*(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key|credentials|database[_-]?url)[\w-]*\b\s*["']?\s*[:=]\s*(?:(?:["'`])[^"'`]+|[\w+/-]{8,}(?:[\s,;]|$))/i;
const bearer = /\bBearer\s+[\w.+/=-]{12,}/i;
const privateKey = /-----BEGIN [^-\r\n]*PRIVATE KEY-----/i;
const terminator = /-----END [^-\r\n]*PRIVATE KEY-----/i;

export function redact(content: string) {
  const lines = sourceLines(content);
  const found: number[] = [];
  let keyBlock = false;
  let continuation = false;
  const safe = lines.map((line, index) => {
    const sensitive =
      keyBlock ||
      continuation ||
      privateKey.test(line) ||
      recognized.test(line) ||
      named.test(line) ||
      bearer.test(line);
    if (privateKey.test(line)) keyBlock = true;
    if (terminator.test(line)) keyBlock = false;
    continuation = sensitive && /[:=]\s*["'`]?\s*$|\\\s*$/.test(line);
    if (!sensitive && !/\b(?:password|secret|api[_-]?key|access[_-]?token)\b\s*[:=]\s*$/i.test(line))
      return line;
    if (!sensitive) continuation = true;
    found.push(index + 1);
    return '/* credential redacted */';
  });
  return { content: safe.join('\n'), lines: found };
}
