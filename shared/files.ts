const languages: Record<string, string> = {
  js: 'javascript',
  jsx: 'jsx',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'tsx',
  mts: 'typescript',
  cts: 'typescript',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  sh: 'bash',
  yml: 'yaml',
  md: 'markdown',
};

export function getLanguage(path: string) {
  const name = path.split('/').at(-1)?.toLowerCase() ?? '';
  if (name === 'dockerfile') return 'docker';
  const extension = name.includes('.') ? (name.split('.').at(-1) ?? '') : '';
  return languages[extension] ?? (extension || 'text');
}

export const sourceLines = (content: string) => content.split(/\r\n|\n|\r/);
import type { SourceRange } from './review.ts';

export function addedLineRanges(diff: string, maxLine: number): SourceRange[] {
  let line = 0;
  const ranges: SourceRange[] = [];
  for (const row of sourceLines(diff)) {
    const header = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row);
    if (header) line = Number(header[1]);
    else if (line > 0 && row.startsWith('+')) {
      if (line <= maxLine) {
        const previous = ranges.at(-1);
        if (previous?.endLine === line - 1) previous.endLine = line;
        else if (ranges.length < 50) ranges.push({ startLine: line, endLine: line });
      }
      line++;
    } else if (line > 0 && row.startsWith(' ')) line++;
  }
  return ranges;
}
