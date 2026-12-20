import { useEffect, useState } from 'react';
import { FileCode, Folder, GitFork, Loader2, Plus, X } from 'lucide-react';
import type { WorkspaceFile } from './useFiles';

interface Props {
  files: WorkspaceFile[];
  activeId?: string;
  runningId?: string;
  disabled: boolean;
  onSelect: (id: string) => void;
  onImport: () => void;
  onRepository: () => void;
  onRemove: (id: string) => void;
  onToggle: (id: string) => void;
}
interface Tree {
  folders: Map<string, Tree>;
  files: WorkspaceFile[];
}

function buildTree(files: WorkspaceFile[]): Tree {
  const root: Tree = { folders: new Map(), files: [] };
  for (const file of files) {
    const directories = file.path.split('/').slice(0, -1);
    let node = root;
    for (const name of directories) {
      const child = node.folders.get(name) ?? { folders: new Map(), files: [] };
      node.folders.set(name, child);
      node = child;
    }
    node.files.push(file);
  }
  return root;
}

function Rows({ tree, props }: { tree: Tree; props: Props }) {
  return (
    <ul className="file-list">
      {[...tree.folders].map(([name, child]) => (
        <li key={name}>
          <details open>
            <summary className="folder-label">
              <Folder size={13} aria-hidden="true" />
              {name}
            </summary>
            <Rows tree={child} props={props} />
          </details>
        </li>
      ))}
      {tree.files.map((file) => (
        <li className="file-row" key={file.id} data-active={file.id === props.activeId || undefined}>
          <input
            className="include-file"
            type="checkbox"
            aria-label={`Select ${file.path} for review context`}
            checked={file.selected}
            disabled={props.disabled}
            onChange={() => props.onToggle(file.id)}
          />
          <button
            className="file-select"
            onClick={() => props.onSelect(file.id)}
            aria-current={file.id === props.activeId || undefined}
            title={file.path}
          >
            <FileCode size={15} aria-hidden="true" />
            <span>
              {file.path.split('/').at(-1)}
              {file.changed ? ' · changed' : ''}
            </span>
          </button>
          {file.id === props.runningId ? (
            <span className="file-progress" role="status" aria-label={`Reviewing ${file.path}`}>
              <Loader2 size={14} className="spinner" aria-hidden="true" />
            </span>
          ) : (
            <button
              className="icon-button file-remove"
              onClick={() => props.onRemove(file.id)}
              disabled={props.disabled}
              aria-label={`Remove ${file.path}`}
              title={`Remove ${file.path}`}
            >
              <X size={14} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function FileExplorer(props: Props) {
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const lastFileId = props.files.at(-1)?.id;
  useEffect(() => setSearch(''), [lastFileId]);
  const visible = props.files.filter(
    (file) =>
      !query || file.path.toLowerCase().includes(query) || file.group?.name.toLowerCase().includes(query),
  );
  const groups = new Map<string, WorkspaceFile[]>();
  for (const file of visible) {
    const key = file.group?.id ?? '';
    const group = groups.get(key) ?? [];
    group.push(file);
    groups.set(key, group);
  }
  return (
    <aside className="files-pane" aria-labelledby="files-title">
      <div className="pane-heading">
        <h2 id="files-title">Files</h2>
        <div className="workspace-actions">
          <button
            className="icon-button"
            onClick={props.onRepository}
            disabled={props.disabled}
            aria-label="Import repository"
            title="Import repository"
          >
            <GitFork size={16} />
          </button>
          <button
            className="icon-button"
            onClick={props.onImport}
            disabled={props.disabled}
            aria-label="Add files"
            title="Add files"
          >
            <Plus size={18} />
          </button>
        </div>
      </div>
      {!props.files.length && <p className="files-empty">No files imported</p>}
      {props.files.length > 0 && (
        <div className="file-search">
          <input
            type="search"
            aria-label="Find workspace files"
            placeholder="Find files or folders"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setSearch('');
            }}
          />
          {search && (
            <div>
              <span role="status">
                {visible.length ? `${visible.length} of ${props.files.length} files` : 'No matching files'}
              </span>
              <button className="text-button" onClick={() => setSearch('')}>
                Clear search
              </button>
            </div>
          )}
        </div>
      )}
      <div className="explorer-groups" key={query}>
        {[...groups].map(([id, files]) =>
          id ? (
            <details key={id} open>
              <summary className="folder-label">
                <Folder size={13} aria-hidden="true" />
                {files[0].group?.name}
                {files[0].group?.pull && ` #${files[0].group.pull}`}
              </summary>
              <Rows tree={buildTree(files)} props={props} />
            </details>
          ) : (
            <Rows key={id} tree={buildTree(files)} props={props} />
          ),
        )}
      </div>
    </aside>
  );
}
