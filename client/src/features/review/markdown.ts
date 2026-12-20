import type { ReviewResult } from '../../../../shared/review.ts';

// Keep imported paths and generated prose literal, including embedded Markdown.
function literal(value: string) {
  return value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => '    ' + line)
    .join('\n');
}

export function reviewMarkdown(report: ReviewResult): string {
  const parts = [
    '# Debugr review',
    '**Score** ' + report.overallScore + '/100 · AI review ' + report.ai.status,
    literal(report.summary),
    '## Findings (' + report.issues.length + ')',
  ];
  if (!report.issues.length) parts.push('No findings in this review.');
  for (const [index, issue] of report.issues.entries()) {
    const location = issue.path + ':' + issue.line + (issue.endLine > issue.line ? '–' + issue.endLine : '');
    parts.push(
      '### ' + (index + 1) + '. ' + issue.severity + ' · ' + issue.type,
      issue.source === 'static' ? 'Static rule match' : 'Unverified AI suggestion',
      literal(location + '\n' + issue.message),
      '**Suggestion**',
      literal(issue.suggestion),
    );
  }
  return parts.join('\n\n') + '\n';
}
