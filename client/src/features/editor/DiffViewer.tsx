import { useMemo } from 'react';
import { diffLines } from 'diff';

export function DiffViewer({ original, modified }: { original: string; modified: string }) {
  const rows = useMemo(() => {
    let before = 0;
    let after = 0;
    return diffLines(original.replace(/\r\n?/g, '\n'), modified.replace(/\r\n?/g, '\n')).flatMap((part) => {
      const kind = part.added ? 'added' : part.removed ? 'removed' : 'context';
      return part.value
        .replace(/\n$/, '')
        .split('\n')
        .map((text) => ({
          text,
          kind,
          before: part.added ? undefined : ++before,
          after: part.removed ? undefined : ++after,
        }));
    });
  }, [original, modified]);

  return (
    <div className="code-scroll" role="region" aria-label="Refactor diff" tabIndex={0}>
      <div className="diff-code">
        {rows.map((row, index) => (
          <div className="diff-line" data-kind={row.kind} key={index}>
            <span aria-hidden="true">{row.before}</span>
            <span aria-hidden="true">{row.after}</span>
            <span aria-label={row.kind === 'context' ? undefined : row.kind}>
              {row.kind === 'added' ? '+' : row.kind === 'removed' ? '−' : ' '}
            </span>
            <code>{row.text}</code>
          </div>
        ))}
      </div>
    </div>
  );
}
