import { limits } from '../../../../shared/review';
import type { WorkspaceFile } from './useFiles';

export interface StoredWorkspace {
  files: WorkspaceFile[];
  activeId?: string;
  nextId: number;
}
const retention = 7 * 24 * 60 * 60 * 1000;

export function readWorkspace(key: string): StoredWorkspace | undefined {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return;
    const value = JSON.parse(raw) as StoredWorkspace & { expiresAt: number };
    if (
      !Number.isFinite(value.expiresAt) ||
      value.expiresAt <= Date.now() ||
      !Array.isArray(value.files) ||
      value.files.length > limits.files ||
      !Number.isSafeInteger(value.nextId) ||
      value.files.some(
        (file) =>
          typeof file?.content !== 'string' ||
          typeof file.path !== 'string' ||
          typeof file?.selected !== 'boolean' ||
          typeof file.id !== 'string' ||
          typeof file.language !== 'string' ||
          file.content.length > limits.fileBytes ||
          file.path.length > 240,
      )
    ) {
      window.localStorage.removeItem(key);
      return;
    }
    return value;
  } catch {
    return;
  }
}

export function writeWorkspace(key: string, value?: StoredWorkspace) {
  if (value)
    window.localStorage.setItem(key, JSON.stringify({ ...value, expiresAt: Date.now() + retention }));
  else window.localStorage.removeItem(key);
}
