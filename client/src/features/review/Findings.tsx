import { useEffect, useState } from 'react';
import { Check, Copy, Download, GitCompareArrows } from 'lucide-react';
import {
  categories,
  severities,
  type CodeIssue,
  type ReviewMode,
  type ReviewResult,
} from '../../../../shared/review';
import { Loading } from '../../components/layout/Loading';
import { reviewMarkdown } from './markdown';

export function downloadReport(report: ReviewResult, format: 'json' | 'md' = 'json') {
  const text = format === 'md' ? reviewMarkdown(report) : JSON.stringify(report, null, 2);
  const type = format === 'md' ? 'text/markdown;charset=utf-8' : 'application/json';
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'debugr-review.' + format;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function findingText(issue: CodeIssue) {
  const range = issue.endLine > issue.line ? `${issue.line}–${issue.endLine}` : issue.line;
  const source = issue.source === 'static' ? 'Static rule match' : 'Unverified AI suggestion';
  return [
    `${issue.path}:${range} · ${issue.severity} · ${issue.type} · ${source}`,
    issue.message,
    issue.suggestion,
  ].join('\n');
}

export function Findings({
  path,
  report,
  mode,
  busy,
  isPull,
  onPreview,
}: {
  path?: string;
  report?: ReviewResult;
  mode?: ReviewMode;
  busy?: boolean;
  isPull?: boolean;
  onPreview?: (issue: CodeIssue) => void;
}) {
  const [severity, setSeverity] = useState('');
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [all, setAll] = useState(!path);
  const [copy, setCopy] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  useEffect(() => {
    setCopyStatus('');
    setCopy('');
  }, [report]);

  async function copyVisible(visible: CodeIssue[]) {
    try {
      await navigator.clipboard.writeText(visible.map(findingText).join('\n\n'));
      setCopyStatus(visible.length === 1 ? 'Copied 1 finding.' : `Copied ${visible.length} findings.`);
    } catch {
      setCopyStatus('Unable to copy findings. Check your clipboard permissions.');
    }
  }
  const query = search.trim().toLowerCase();
  const issues = report?.issues.filter(
    (issue) =>
      (all || issue.path === path) &&
      (!severity || issue.severity === severity) &&
      (!category || issue.type === category) &&
      (!query ||
        [issue.path, issue.message, issue.suggestion].some((text) => text.toLowerCase().includes(query))),
  );
  return (
    <>
      {busy && <Loading className="findings-status">Reviewing selected files…</Loading>}
      {!busy && !report && (
        <p className="findings-status">
          {path ? 'Run Analyze or Debug to see findings here.' : 'No reviews yet.'}
        </p>
      )}
      {report && (
        <>
          <div className="review-overview">
            <div className="review-score">
              <span>
                {report.ai.status === 'complete'
                  ? mode === 'debug'
                    ? 'Debug score'
                    : 'Review score'
                  : 'Static score'}
              </span>
              <span>
                <strong>{report.overallScore}</strong>
                <span className="score-scale"> / 100</span>
              </span>
            </div>
            <meter
              className="score-meter"
              min={0}
              max={100}
              low={60}
              high={80}
              optimum={100}
              value={report.overallScore}
              aria-label="Review score"
            />
            <p>{report.summary}</p>
            {report.ai.status === 'unavailable' && (
              <p role="status">Gemini was unavailable. Showing static checks.</p>
            )}
            {report.historyWarning && <p role="status">{report.historyWarning}</p>}
            <div className="report-downloads">
              <button className="text-button" onClick={() => downloadReport(report)}>
                <Download size={14} aria-hidden="true" />
                Download report (JSON)
              </button>
              <button className="text-button" onClick={() => downloadReport(report, 'md')}>
                <Download size={14} aria-hidden="true" />
                Download Markdown
              </button>
            </div>
          </div>
          <div className="review-filters" onChange={() => setCopyStatus('')}>
            <label className="finding-search">
              Search findings
              <input
                type="search"
                placeholder="File, message or suggestion"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label>
              Severity
              <select value={severity} onChange={(event) => setSeverity(event.target.value)}>
                <option value="">All</option>
                {severities.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Category
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                <option value="">All</option>
                {categories.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            {path && (
              <label className="checkbox-label">
                <input type="checkbox" checked={all} onChange={(event) => setAll(event.target.checked)} />
                All reviewed files
              </label>
            )}
            <div className="finding-filter-summary">
              <span role="status">
                Showing {issues?.length} of {report.issues.length}
              </span>
              {(search || severity || category) && (
                <button
                  className="text-button"
                  onClick={() => {
                    setCopyStatus('');
                    setSearch('');
                    setSeverity('');
                    setCategory('');
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
            <div className="copy-findings">
              <button
                className="text-button"
                disabled={!issues?.length}
                onClick={() => issues && void copyVisible(issues)}
              >
                <Copy size={14} aria-hidden="true" /> Copy visible findings
              </button>
              <span role="status">{copyStatus}</span>
            </div>
          </div>
          {issues?.length ? (
            <ul className="finding-list">
              {issues.map((issue) => (
                <li className="finding" key={issue.id}>
                  <div className="finding-meta">
                    <span className="severity" data-severity={issue.severity}>
                      {issue.severity}
                    </span>
                    <span className="finding-type">{issue.type}</span>
                    <span className="finding-line">
                      Line {issue.line}
                      {issue.endLine > issue.line && `–${issue.endLine}`}
                    </span>
                  </div>
                  {all && (
                    <p>
                      <code>{issue.path}</code>
                    </p>
                  )}
                  <h3>{issue.message}</h3>
                  <p>{issue.suggestion}</p>
                  <p className="finding-line">
                    {issue.source === 'static' ? 'Static rule match' : 'Unverified AI suggestion'}
                  </p>
                  {!!issue.relatedPaths?.length && <p>Related files {issue.relatedPaths.join(', ')}</p>}
                  {issue.evidence && (
                    <details className="finding-evidence">
                      <summary>Evidence</summary>
                      <pre>{issue.evidence}</pre>
                    </details>
                  )}
                  {issue.refactoredCode !== undefined && onPreview && (
                    <button
                      className="text-button"
                      onClick={() => onPreview(issue)}
                      aria-controls="editor-content"
                    >
                      <GitCompareArrows size={15} aria-hidden="true" />
                      View diff
                    </button>
                  )}
                  {isPull && (
                    <details className="finding-evidence">
                      <summary>Preview PR comment</summary>
                      <p>
                        {issue.path}:{issue.line} ·{' '}
                        {issue.source === 'ai' ? 'Unverified suggestion' : 'Static rule match'}
                      </p>
                      <p>
                        {issue.message} {issue.suggestion}
                      </p>
                      <button
                        className="text-button"
                        onClick={() =>
                          void navigator.clipboard
                            .writeText(`${issue.path}:${issue.line}\n${issue.message}\n\n${issue.suggestion}`)
                            .then(() => setCopy('Comment copied.'))
                            .catch(() => setCopy('Unable to copy the comment.'))
                        }
                      >
                        Copy comment
                      </button>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="findings-status">
              <Check size={16} aria-hidden="true" />
              {report.issues.length ? 'No findings match these filters.' : 'No findings in this review.'}
            </p>
          )}
          {copy && (
            <p className="findings-status" role="status">
              {copy}
            </p>
          )}
        </>
      )}
    </>
  );
}
