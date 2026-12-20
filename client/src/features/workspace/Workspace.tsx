import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { History, LogOut, Settings } from 'lucide-react';
import { useDropzone } from 'react-dropzone';
import { getLanguage } from '../../../../shared/files';
import {
  limits,
  type CodeIssue,
  type RepositoryImport,
  type ReviewMode,
  type ReviewOptions,
  type User,
} from '../../../../shared/review';
import { Loading } from '../../components/layout/Loading';
import { Wordmark } from '../../components/layout/Wordmark';
import { EditorPane, type EditorView } from '../editor/EditorPane';
import { Findings } from '../review/Findings';
import { useCodeReview } from '../review/useCodeReview';
import { SettingsModal } from '../settings/SettingsModal';
import { FileExplorer } from './FileExplorer';
import { PasteDialog } from './PasteDialog';
import { useFiles } from './useFiles';

const RepositoryDialog = lazy(() =>
  import('../repository/RepositoryDialog').then((module) => ({ default: module.RepositoryDialog })),
);
const HistoryDialog = lazy(() =>
  import('../history/HistoryDialog').then((module) => ({ default: module.HistoryDialog })),
);

export function Workspace({ user, signOut }: { user: User; signOut: () => Promise<void> }) {
  const [view, setView] = useState<EditorView>('code');
  const [modal, setModal] = useState<'settings' | 'repository' | 'history' | 'paste'>();
  const [settings, setSettings] = useState<ReviewOptions>({
    autoFix: false,
    deepDebug: true,
    saveHistory: false,
  });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const settingsButton = useRef<HTMLButtonElement>(null);
  const editor = useRef<HTMLElement>(null);
  const signingOut = useRef(false);
  const workspace = useFiles(user.id);
  const review = useCodeReview();
  const { activeFile } = workspace;
  const current = activeFile && review.reviews[activeFile.id];
  const close = () => setModal(undefined);

  async function loadFiles(files: File[]) {
    setError('');
    setNotice('');
    const results = await Promise.allSettled(
      files
        .slice(0, limits.files)
        .filter((file) => file.size <= limits.fileBytes)
        .map(async (file) => ({
          path: file.name,
          content: await file.text(),
          language: getLanguage(file.name),
        })),
    );
    const items = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
    const skipped = files.length - items.length + workspace.add(items);
    if (skipped)
      setError(
        `${skipped} ${skipped === 1 ? 'file was' : 'files were'} skipped because of a read error or workspace limits.`,
      );
  }
  const drop = useDropzone({ onDrop: loadFiles, noClick: true, noKeyboard: true, disabled: !!review.busy });

  function run(mode: ReviewMode, selection = false) {
    if (!activeFile) return;
    const targets = selection
      ? workspace.related.filter((file) => file.selected && (!activeFile.group?.pull || file.changed))
      : [activeFile];
    void review.run(activeFile, workspace.related, targets, mode, settings);
  }
  useEffect(() => {
    if (!activeFile || modal || review.busy) return;
    function handleShortcut(event: KeyboardEvent) {
      if (
        event.key !== 'Enter' ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing
      )
        return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]'))
      )
        return;
      event.preventDefault();
      run(event.shiftKey ? 'debug' : 'analyze');
    }
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  });

  function preview(issue: CodeIssue) {
    if (!current) return;
    const file = workspace.related.find((item) => item.path === issue.path);
    if (!file) return;
    workspace.select(file.id);
    review.select(file.id, issue, current);
    setView('diff');
    editor.current?.focus({ preventScroll: true });
    editor.current?.scrollIntoView({ block: 'nearest' });
  }
  function importRepository(result: RepositoryImport) {
    const skipped = workspace.addRepository(result);
    setView('code');
    setNotice(
      skipped === result.files.length
        ? 'Workspace limit reached. Remove files before importing another repository.'
        : `Imported ${result.files.length - skipped} files from ${result.name}. ${result.skipped + skipped} skipped.`,
    );
    close();
  }
  async function logout() {
    if (signingOut.current) return;
    signingOut.current = true;
    try {
      await signOut();
    } catch {
      setError('Unable to sign out. Please try again.');
    } finally {
      signingOut.current = false;
    }
  }
  const initials = user.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((name) => name[0])
    .join('')
    .toUpperCase();

  return (
    <div className="app-shell">
      <header className="app-bar">
        <Wordmark />
        <div className="account-controls">
          <span className="account" title={user.name}>
            <span className="account-initials" aria-hidden="true">
              {initials}
            </span>
            <span className="account-name">{user.name}</span>
          </span>
          <button
            className="icon-button"
            onClick={() => setModal('history')}
            aria-label="Review history"
            title="Review history"
          >
            <History size={17} />
          </button>
          <button
            ref={settingsButton}
            className="icon-button"
            onClick={() => setModal('settings')}
            aria-label="Settings"
            title="Settings"
          >
            <Settings size={17} />
          </button>
          <button
            className="icon-button"
            onClick={() => void logout()}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut size={17} />
          </button>
        </div>
      </header>
      <SettingsModal
        isOpen={modal === 'settings'}
        onClose={() => {
          close();
          settingsButton.current?.focus();
        }}
        settings={settings}
        onUpdate={(key, value) => setSettings((previous) => ({ ...previous, [key]: value }))}
        remember={workspace.remember}
        onRemember={workspace.rememberWorkspace}
        storageError={workspace.storageError}
      />
      <Suspense fallback={<Loading className="workspace-notice">Loading dialog…</Loading>}>
        {modal === 'repository' && <RepositoryDialog onClose={close} onImport={importRepository} />}
        {modal === 'history' && <HistoryDialog onClose={close} />}
        {modal === 'paste' && (
          <PasteDialog onClose={close} onAdd={(name, text) => !workspace.addManual(name, text)} />
        )}
      </Suspense>
      {(error || review.error || workspace.storageError) && (
        <p role="alert" className="workspace-error">
          {error || review.error || workspace.storageError}
        </p>
      )}
      {notice && (
        <p role="status" className="workspace-notice">
          {notice}
        </p>
      )}
      <div
        {...drop.getRootProps({
          className: 'workspace-grid',
          'data-dragging': drop.isDragActive || undefined,
        })}
      >
        <input {...drop.getInputProps({ id: 'file-input', 'aria-label': 'Import source files' })} />
        <FileExplorer
          files={workspace.files}
          activeId={workspace.activeId}
          runningId={review.busy?.id}
          disabled={!!review.busy}
          onSelect={(id) => {
            workspace.select(id);
            setView('code');
          }}
          onImport={drop.open}
          onRepository={() => setModal('repository')}
          onToggle={workspace.toggle}
          onRemove={(id) => {
            workspace.remove(id);
            review.remove(id);
            setView('code');
          }}
        />
        <EditorPane
          key={activeFile?.id}
          file={activeFile}
          issues={current?.report.issues.filter((issue) => issue.path === activeFile?.path)}
          issue={current?.selected}
          busy={review.busy?.id === activeFile?.id ? review.busy?.mode : undefined}
          reviewing={!!review.busy}
          onAnalyze={run}
          onReviewSelection={
            workspace.related.length > 1 || activeFile?.group?.pull ? () => run('analyze', true) : undefined
          }
          onCancel={review.cancel}
          onImport={drop.open}
          onPaste={() => setModal('paste')}
          view={view}
          onView={setView}
          pane={editor}
        />
        <aside className="findings-pane" aria-labelledby="findings-title">
          <div className="pane-heading">
            <h2 id="findings-title">Findings</h2>
            {current && <span className="findings-count">{current.report.issues.length}</span>}
          </div>
          <div className="findings-body">
            <Findings
              path={activeFile?.path}
              key={activeFile?.id}
              report={current?.report}
              mode={current?.mode}
              busy={!!review.busy}
              isPull={!!activeFile?.group?.pull}
              onPreview={preview}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}
