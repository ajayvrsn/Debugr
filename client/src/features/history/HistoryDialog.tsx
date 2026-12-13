import { useEffect, useRef, useState } from 'react';
import type { HistoryEntry, ReviewResult } from '../../../../shared/review';
import { Dialog } from '../../components/layout/Dialog';
import { Loading } from '../../components/layout/Loading';
import { api } from '../../services/api';
import { Findings } from '../review/Findings';

interface Page {
  items: HistoryEntry[];
  next?: number;
}

export function HistoryDialog({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<Page>();
  const [active, setActive] = useState<{ entry: HistoryEntry; report: ReviewResult }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = useRef<AbortController | null>(null);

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
        setError(failure instanceof Error ? failure.message : 'Unable to load review history.');
    } finally {
      if (current.current === controller) current.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function page(before?: number) {
    return run(async (signal) => {
      const data = await api<Page>(before ? `/api/reviews?before=${before}` : '/api/reviews', { signal });
      setList((previous) => ({
        items: [...(before ? (previous?.items ?? []) : []), ...data.items],
        next: data.next,
      }));
    });
  }
  useEffect(() => {
    void page();
    return () => {
      current.current?.abort();
      current.current = null;
    };
  }, []);
  return (
    <Dialog title="Review history" onClose={onClose}>
      {busy && <Loading className="findings-status">Loading history…</Loading>}
      {error && (
        <p className="notice-error" role="alert">
          {error}
        </p>
      )}
      {active ? (
        <>
          <button className="text-button" onClick={() => setActive(undefined)}>
            Back to history
          </button>
          <Findings report={active.report} mode={active.entry.mode} />
        </>
      ) : (
        <>
          {list && !list.items.length && (
            <p className="findings-status">
              No saved reviews. Enable review history in Settings to save future reports.
            </p>
          )}
          {list && (
            <ul className="history-list">
              {list.items.map((entry) => (
                <li key={entry.id}>
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() =>
                      void run(async (signal) => {
                        const report = await api<ReviewResult>(`/api/reviews/${entry.id}`, { signal });
                        setActive({ entry, report });
                      })
                    }
                  >
                    {new Date(entry.createdAt).toLocaleString()} · {entry.mode} · {entry.count} findings
                  </button>
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => {
                      if (!window.confirm('Permanently delete this saved review?')) return;
                      void run(async (signal) => {
                        await api(`/api/reviews/${entry.id}`, { method: 'DELETE', signal });
                        setList(
                          (previous) =>
                            previous && {
                              ...previous,
                              items: previous.items.filter((item) => item.id !== entry.id),
                            },
                        );
                      });
                    }}
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
          {list?.next && (
            <button className="button" disabled={busy} onClick={() => void page(list.next)}>
              Load more
            </button>
          )}
        </>
      )}
    </Dialog>
  );
}
