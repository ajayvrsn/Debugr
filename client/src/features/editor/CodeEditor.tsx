import { useMemo } from 'react';
import { PrismAsyncLight as SyntaxHighlighter } from 'react-syntax-highlighter';
import type { CodeIssue } from '../../../../shared/review';

interface CodeEditorProps {
  code: string;
  language: string;
  issues?: CodeIssue[];
}

export default function CodeEditor({ code, language, issues }: CodeEditorProps) {
  const linesWithFindings = useMemo(
    () =>
      new Set(
        issues?.flatMap((issue) =>
          Array.from({ length: issue.endLine - issue.line + 1 }, (_, index) => issue.line + index),
        ),
      ),
    [issues],
  );

  return (
    <div className="code-scroll" role="region" aria-label="Source code" tabIndex={0}>
      <SyntaxHighlighter
        language={language}
        useInlineStyles={false}
        showLineNumbers
        lineNumberStyle={{ minWidth: '4em', paddingRight: 16 }}
        wrapLines
        lineProps={(lineNumber) => ({
          className: linesWithFindings.has(lineNumber) ? 'code-line code-line-finding' : 'code-line',
        })}
      >
        {code.replace(/\r\n?/g, '\n')}
      </SyntaxHighlighter>
    </div>
  );
}
