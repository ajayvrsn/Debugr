import { lazy, Suspense, useState, type Ref } from 'react';
import { FileCode, GitCompareArrows, Loader2, Upload } from 'lucide-react';
import { sourceLines } from '../../../../shared/files';
import type { CodeIssue, ReviewMode } from '../../../../shared/review';
import { Loading } from '../../components/layout/Loading';
import type { WorkspaceFile } from '../workspace/useFiles';
import { DiffViewer } from './DiffViewer';

const CodeEditor = lazy(() => import('./CodeEditor'));
export type EditorView = 'code' | 'diff' | 'changes';

export function EditorPane({
  file,
  issues,
  issue,
  busy,
  reviewing,
  onAnalyze,
  onReviewSelection,
  onCancel,
  onImport,
  onPaste,
  view,
  onView,
  pane,
}: {
  file?: WorkspaceFile;
  issues?: CodeIssue[];
  issue?: CodeIssue;
  busy?: ReviewMode;
  reviewing: boolean;
  onAnalyze: (mode: ReviewMode) => void;
  onReviewSelection?: () => void;
  onCancel: () => void;
  onImport: () => void;
  onPaste: () => void;
  view: EditorView;
  onView: (view: EditorView) => void;
  pane: Ref<HTMLElement>;
}) {
  const [copy, setCopy] = useState('');
  const lineCount = file ? sourceLines(file.content).length : 0;
  return (
    <main ref={pane} className="editor-pane" aria-labelledby="editor-title" tabIndex={-1}>
      <div className="editor-toolbar">
        <h1 id="editor-title" title={file?.path}>
          {file && <FileCode size={17} aria-hidden="true" />}
          <span>{file?.path ?? 'Editor'}</span>
        </h1>
        <div className="editor-actions">
          <button
            className="button button-primary"
            disabled={!file || reviewing}
            aria-keyshortcuts="Control+Enter Meta+Enter"
            title="Analyze (Ctrl or ⌘ + Enter)"
            onClick={() => onAnalyze('analyze')}
          >
            {busy === 'analyze' && <Loader2 className="spinner" size={14} aria-hidden="true" />}Analyze
          </button>
          <button
            className="button"
            disabled={!file || reviewing}
            aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter"
            title="Debug (Ctrl or ⌘ + Shift + Enter)"
            onClick={() => onAnalyze('debug')}
          >
            {busy === 'debug' && <Loader2 className="spinner" size={14} aria-hidden="true" />}Debug
          </button>
          {reviewing ? (
            <button className="button" onClick={onCancel}>
              Cancel
            </button>
          ) : (
            <>
              {onReviewSelection && (
                <button className="button" onClick={onReviewSelection}>
                  {file?.group?.pull ? 'Review PR files' : 'Review selection'}
                </button>
              )}
              <button className="button" onClick={onPaste}>
                Paste code
              </button>
            </>
          )}
        </div>
      </div>
      {file && (
        <div className="editor-view-bar">
          <div className="editor-view-options" role="group" aria-label="Editor view">
            <button onClick={() => onView('code')} aria-pressed={view === 'code'}>
              Code
            </button>
            <button onClick={() => onView('diff')} aria-pressed={view === 'diff'}>
              Diff
            </button>
            {file.diff && (
              <button onClick={() => onView('changes')} aria-pressed={view === 'changes'}>
                PR changes
              </button>
            )}
          </div>
          <span className="editor-meta">
            {file.language} <span aria-hidden="true">·</span> {lineCount} {lineCount === 1 ? 'line' : 'lines'}
          </span>
        </div>
      )}
      <div className="editor-body" id="editor-content">
        {!file && (
          <div className="empty-editor">
            <span className="empty-icon">
              <FileCode size={23} aria-hidden="true" />
            </span>
            <h2>Open a source file</h2>
            <p>Drop files here or choose them from your device.</p>
            <button className="button button-primary" onClick={onImport}>
              <Upload size={15} aria-hidden="true" />
              Import files
            </button>
          </div>
        )}
        {file && view === 'code' && (
          <Suspense fallback={<Loading className="editor-placeholder">Loading code…</Loading>}>
            <CodeEditor code={file.content} language={file.language} issues={issues} />
          </Suspense>
        )}
        {file && view === 'changes' && (
          <pre className="pr-changes code-scroll" tabIndex={0} aria-label="GitHub pull request diff">
            {file.diff}
          </pre>
        )}
        {file &&
          view === 'diff' &&
          (issue?.refactoredCode !== undefined ? (
            <div className="diff-preview">
              <div className="workspace-actions patch-actions">
                <button
                  className="text-button"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(issue.refactoredCode ?? '')
                      .then(() => setCopy('Suggested file copied.'))
                      .catch(() => setCopy('Unable to copy.'))
                  }
                >
                  Copy suggested file
                </button>
                {copy && <span role="status">{copy}</span>}
              </div>
              <DiffViewer original={file.content} modified={issue.refactoredCode} />
            </div>
          ) : (
            <div className="empty-editor">
              <span className="empty-icon">
                <GitCompareArrows size={23} aria-hidden="true" />
              </span>
              <p>Choose a suggested fix in Findings to see the diff.</p>
            </div>
          ))}
      </div>
    </main>
  );
}
