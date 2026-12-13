import { useState } from 'react';
import type { RepositoryImport } from '../../../../shared/review';
import { Dialog } from '../../components/layout/Dialog';
import { Loading } from '../../components/layout/Loading';
import { useRepository } from './useRepository';

export function RepositoryDialog({
  onClose,
  onImport,
}: {
  onClose: () => void;
  onImport: (result: RepositoryImport) => void;
}) {
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [pull, setPull] = useState('');
  const [directory, setDirectory] = useState('');
  const { capabilities, busy, error, pulls, clearPulls, github, list, zip } = useRepository(onImport);
  return (
    <Dialog title="Import repository" onClose={onClose}>
      <form
        className="auth-form"
        onSubmit={(event) => {
          event.preventDefault();
          void github(url, token, pull ? Number(pull) : undefined, directory.trim() || undefined);
        }}
      >
        <label>
          GitHub URL
          <input
            type="url"
            required
            maxLength={500}
            placeholder="https://github.com/owner/repository"
            value={url}
            disabled={busy}
            onChange={(event) => {
              setUrl(event.target.value);
              setPull('');
              clearPulls();
            }}
          />
        </label>
        <details className="finding-evidence">
          <summary>Import a directory</summary>
          <label>
            Repository directory (optional)
            <input
              disabled={busy}
              value={directory}
              maxLength={180}
              placeholder="src/server"
              onChange={(event) => setDirectory(event.target.value)}
            />
          </label>
        </details>
        {capabilities?.privateGitHub && (
          <label>
            GitHub read token (optional)
            <input
              type="password"
              autoComplete="off"
              value={token}
              disabled={busy}
              maxLength={250}
              onChange={(event) => {
                setToken(event.target.value);
                setPull('');
                clearPulls();
              }}
            />
          </label>
        )}
        {!!pulls.length && (
          <label>
            Open pull request
            <select value={pull} onChange={(event) => setPull(event.target.value)} disabled={busy}>
              <option value="">Default branch</option>
              {pulls.map((item) => (
                <option key={item.number} value={item.number}>
                  #{item.number} {item.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="workspace-actions">
          <button className="button button-primary" disabled={busy} type="submit">
            Import GitHub
          </button>
          {(capabilities?.pullRequests ||
            (capabilities?.privateGitHub && token.startsWith('github_pat_'))) && (
            <button
              className="button"
              type="button"
              disabled={busy || !url}
              onClick={() => void list(url, token)}
            >
              List pull requests
            </button>
          )}
        </div>
      </form>
      <div className="auth-divider">or</div>
      <label className="archive-picker">
        ZIP archive
        <input
          type="file"
          accept=".zip,application/zip"
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void zip(file);
          }}
        />
      </label>
      {busy && <Loading className="findings-status">Importing from GitHub or ZIP…</Loading>}
      {error && (
        <p className="notice-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
