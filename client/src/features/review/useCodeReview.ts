import { useEffect, useRef, useState } from 'react';
import type { CodeIssue, ReviewMode, ReviewOptions, ReviewResult } from '../../../../shared/review';
import { addedLineRanges, sourceLines } from '../../../../shared/files';
import { post } from '../../services/api';
import type { WorkspaceFile } from '../workspace/useFiles';

interface FileReview {
  report: ReviewResult;
  mode: ReviewMode;
  selected?: CodeIssue;
}

export function useCodeReview() {
  const [reviews, setReviews] = useState<Record<string, FileReview>>({});
  const [busy, setBusy] = useState<{ id: string; mode: ReviewMode }>();
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function run(
    active: WorkspaceFile,
    files: WorkspaceFile[],
    targets: WorkspaceFile[],
    mode: ReviewMode,
    options: ReviewOptions,
  ) {
    if (request.current) return;
    if (!targets.length || targets.length > 10) {
      setError('Select between 1 and 10 files for this review.');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setBusy({ id: active.id, mode });
    try {
      const ranges = targets.flatMap((file) => {
        const changed = file.diff && addedLineRanges(file.diff, sourceLines(file.content).length);
        return changed?.length ? [[file.path, changed]] : [];
      });
      const report = await post<ReviewResult>(
        `/api/${mode}`,
        {
          targets: targets.map((file) => file.path),
          files: files
            .filter((file) => file.selected || targets.some((target) => target.id === file.id))
            .map(({ path, content }) => ({ path, content })),
          focusRanges: ranges.length ? Object.fromEntries(ranges) : undefined,
          options,
        },
        controller.signal,
      );
      setReviews((previous) => {
        const selected =
          options.autoFix && mode === 'analyze'
            ? report.issues.find(
                (issue) =>
                  issue.type === 'style' && issue.severity === 'low' && issue.refactoredCode !== undefined,
              )
            : undefined;
        const next = { ...previous };
        for (const file of targets)
          next[file.id] = { report, mode, selected: selected?.path === file.path ? selected : undefined };
        return next;
      });
    } catch (failure) {
      if (!controller.signal.aborted)
        setError(failure instanceof Error ? failure.message : 'Unable to review the selected files.');
    } finally {
      request.current = null;
      setBusy(undefined);
    }
  }

  function select(id: string, issue: CodeIssue, review: FileReview) {
    setReviews((previous) => ({ ...previous, [id]: { ...review, selected: issue } }));
  }
  function remove(id: string) {
    setReviews((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }
  return { reviews, busy, error, run, select, remove, cancel: () => request.current?.abort() };
}
