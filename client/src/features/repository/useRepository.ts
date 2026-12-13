import { useEffect, useRef, useState } from 'react';
import { limits, type RepositoryImport } from '../../../../shared/review';
import { api, post } from '../../services/api';

interface Pull {
  number: number;
  title: string;
}
interface Capabilities {
  privateGitHub: boolean;
  pullRequests: boolean;
}

export function useRepository(onImport: (result: RepositoryImport) => void) {
  const [capabilities, setCapabilities] = useState<Capabilities>();
  const [pulls, setPulls] = useState<Pull[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    api<Capabilities>('/api/repository/capabilities', { signal: controller.signal })
      .then(setCapabilities)
      .catch(() => undefined);
    return () => {
      controller.abort();
      current.current?.abort();
    };
  }, []);

  async function run(call: (signal: AbortSignal) => Promise<void>) {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    setError('');
    try {
      await call(controller.signal);
    } catch (failure) {
      if (!controller.signal.aborted)
        setError(failure instanceof Error ? failure.message : 'Unable to import the repository.');
    } finally {
      current.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return {
    capabilities,
    pulls,
    busy,
    error,
    clearPulls: () => setPulls([]),
    github: (url: string, token: string, pull?: number, directory?: string) =>
      run(async (signal) => {
        onImport(
          await post<RepositoryImport>(
            '/api/repository/github',
            { url, token: token || undefined, pull, directory },
            signal,
          ),
        );
      }),
    list: (url: string, token: string) =>
      run(async (signal) => {
        const found = await post<Pull[]>('/api/repository/pulls', { url, token: token || undefined }, signal);
        setPulls(found);
        if (!found.length) setError('No open pull requests were found.');
      }),
    zip: (file: File) =>
      run(async (signal) => {
        if (file.size > limits.archiveBytes) throw new Error('Choose a ZIP archive of at most 2 MiB.');
        onImport(
          await api<RepositoryImport>('/api/repository/zip', {
            method: 'POST',
            headers: { 'Content-Type': 'application/zip' },
            body: file,
            signal,
          }),
        );
      }),
  };
}
