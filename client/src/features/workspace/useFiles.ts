import { useEffect, useRef, useState } from 'react';
import { getLanguage } from '../../../../shared/files';
import { limits, type RepositoryImport, type SourceFile } from '../../../../shared/review';
import { readWorkspace, writeWorkspace } from './workspaceStorage';

export interface WorkspaceFile extends SourceFile {
  id: string;
  language: string;
  group?: { id: string; name: string; pull?: number };
  changed?: boolean;
  diff?: string;
  selected: boolean;
}

const bytes = (value: string) => new TextEncoder().encode(value).length;

export function useFiles(userId: number) {
  const storageKey = `debugr.workspace.v2.${userId}`;
  const [saved] = useState(() => readWorkspace(storageKey));
  const [remember, setRemember] = useState(!!saved);
  const [storageError, setStorageError] = useState('');
  const [files, setFiles] = useState<WorkspaceFile[]>(saved?.files ?? []);
  const [activeId, setActiveId] = useState<string | undefined>(saved?.activeId);
  const nextId = useRef(saved?.nextId ?? 0);
  const current = useRef(files);

  useEffect(() => {
    if (!remember) return;
    try {
      writeWorkspace(storageKey, { files, activeId, nextId: nextId.current });
      setStorageError('');
    } catch {
      setStorageError('The browser could not save this workspace.');
    }
  }, [storageKey, files, activeId, remember]);

  function rememberWorkspace(enabled: boolean) {
    if (!enabled) {
      try {
        writeWorkspace(storageKey);
      } catch {
        setStorageError('The browser could not clear the saved workspace.');
        return;
      }
      setStorageError('');
    }
    setRemember(enabled);
  }

  function add(items: RepositoryImport['files'], group?: WorkspaceFile['group']) {
    const existing = current.current;
    const names = new Set(
      existing.filter((file) => file.group?.id === group?.id).map((file) => file.path.toLowerCase()),
    );
    const added: WorkspaceFile[] = [];
    let size = existing.reduce((sum, file) => sum + bytes(file.content), 0);
    for (const item of items) {
      const length = bytes(item.content);
      if (
        length > limits.fileBytes ||
        size + length > limits.workspaceBytes ||
        existing.length + added.length >= limits.files
      )
        continue;
      const original = item.path;
      let path = original;
      for (let suffix = 2; names.has(path.toLowerCase()); suffix++) {
        const dot = original.lastIndexOf('.');
        path =
          dot <= original.lastIndexOf('/') + 1
            ? `${original}-${suffix}`
            : `${original.slice(0, dot)}-${suffix}${original.slice(dot)}`;
      }
      names.add(path.toLowerCase());
      size += length;
      added.push({ ...item, path, group, id: String(++nextId.current), selected: true });
    }
    if (added.length) {
      current.current = [...existing, ...added];
      setFiles(current.current);
      setActiveId((previous) =>
        group ? (added.find((file) => file.changed)?.id ?? added[0].id) : (previous ?? added[0].id),
      );
    }
    return items.length - added.length;
  }
  function remove(id: string) {
    current.current = current.current.filter((file) => file.id !== id);
    setFiles(current.current);
    setActiveId((previous) => (previous === id ? current.current[0]?.id : previous));
  }
  function toggle(id: string) {
    current.current = current.current.map((file) =>
      file.id === id ? { ...file, selected: !file.selected } : file,
    );
    setFiles(current.current);
  }
  function addManual(path: string, content: string) {
    return add([{ path, content, language: getLanguage(path) }]);
  }
  function addRepository(repository: RepositoryImport) {
    return add(repository.files, {
      id: String(++nextId.current),
      name: repository.name,
      pull: repository.pullRequest?.number,
    });
  }
  const activeFile = files.find((file) => file.id === activeId);
  const related = files.filter((file) => activeFile && file.group?.id === activeFile.group?.id);
  return {
    files,
    activeFile,
    activeId,
    select: setActiveId,
    add,
    remove,
    toggle,
    related,
    addManual,
    addRepository,
    remember,
    rememberWorkspace,
    storageError,
  };
}
