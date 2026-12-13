import { createHash } from 'node:crypto';
import { sourceLines } from '../../../shared/files.ts';
import {
  limits,
  type CodeIssue,
  type ReviewMode,
  type ReviewOptions,
  type ReviewResult,
  type SourceFile,
  type SourceRange,
} from '../../../shared/review.ts';
import type { Gemini } from '../../integrations/gemini/client.ts';
import type { ModelReport } from '../../integrations/gemini/schema.ts';
import { AppError } from '../../utils/errors.ts';
import { log } from '../../utils/log.ts';
import { buildGraph } from '../analysis/ast.ts';
import { retrieveContext, type Excerpt } from '../analysis/context.ts';
import { redact } from '../analysis/secrets.ts';
import { staticFindings } from '../analysis/static.ts';
import { decodeText, excluded, safePath } from '../repository/files.ts';

type Draft = Omit<CodeIssue, 'id'>;
const invalidFiles = () =>
  new AppError(400, 'INVALID_FILES', 'Provide unique text files within the workspace limits.');

export function prepareFiles(
  files: SourceFile[],
  targets: string[],
  focusRanges?: Record<string, SourceRange[]>,
) {
  const originals = new Map<string, string>();
  const sanitized = new Map<string, SourceFile>();
  const detected = new Map<string, number[]>();
  const paths = new Set<string>();
  let bytes = 0;
  for (const file of files) {
    const path = safePath(file.path);
    const data = Buffer.from(file.content);
    bytes += data.length;
    if (data.length > limits.fileBytes || bytes > limits.workspaceBytes || paths.has(path.toLowerCase()))
      throw invalidFiles();
    paths.add(path.toLowerCase());
    if (excluded(path) || redact(path).lines.length || decodeText(data) === undefined) continue;
    const safe = redact(file.content);
    originals.set(path, file.content);
    detected.set(path, safe.lines);
    sanitized.set(path, { path, content: safe.content });
  }
  const focus = [...new Set(targets)];
  if (!focus.length || focus.some((path) => !originals.get(path)?.trim())) throw invalidFiles();
  const ranges = new Map<string, SourceRange[]>();
  for (const [path, values] of Object.entries(focusRanges ?? {})) {
    if (
      !focus.includes(path) ||
      values.some((value) => value.endLine > sourceLines(originals.get(path)!).length)
    )
      throw invalidFiles();
    ranges.set(
      path,
      [...values].sort((a, b) => a.startLine - b.startLine),
    );
  }
  return { originals, sanitized, detected, focus, ranges };
}

function inFocus(files: ReturnType<typeof prepareFiles>, path: string, line: number, endLine = line) {
  return files.ranges.get(path)?.some((range) => range.startLine <= endLine && range.endLine >= line) ?? true;
}

function validateModel(
  report: ModelReport,
  files: ReturnType<typeof prepareFiles>,
  context: Excerpt[],
  mode: ReviewMode,
): Draft[] {
  const seen = new Set(context.map((file) => file.path));
  return report.issues.flatMap((issue) => {
    const { path, line, endLine, type } = issue;
    const original = files.originals.get(path);
    if (
      original === undefined ||
      endLine < line ||
      endLine - line > 100 ||
      !inFocus(files, path, line, endLine) ||
      (mode === 'debug' && type !== 'bug') ||
      !context.some(
        (excerpt) =>
          excerpt.target && excerpt.path === path && excerpt.startLine <= line && excerpt.endLine >= endLine,
      )
    )
      return [];
    const evidence = sourceLines(files.sanitized.get(path)!.content)
      .slice(line - 1, endLine)
      .join('\n')
      .trim()
      .slice(0, 1000);
    const suggestion: Draft = {
      path,
      line,
      endLine,
      type,
      severity: issue.severity,
      evidence,
      message: redact(issue.message).content,
      suggestion: redact(issue.suggestion).content,
      source: 'ai',
      verification: 'unverified',
      relatedPaths: [
        ...new Set(issue.relatedPaths?.filter((related) => related !== path && seen.has(related))),
      ],
    };
    const edit = issue.patch;
    if (
      !edit ||
      files.detected.get(path)?.length ||
      edit.endLine < edit.startLine ||
      edit.endLine - edit.startLine > 80 ||
      edit.startLine > endLine ||
      edit.endLine < line ||
      !context.some(
        (excerpt) =>
          excerpt.path === path && excerpt.startLine <= edit.startLine && excerpt.endLine >= edit.endLine,
      ) ||
      redact(edit.replacement).lines.length ||
      edit.replacement.includes('\0')
    )
      return [suggestion];
    const lines = sourceLines(original);
    const before = sourceLines(edit.original).join('\n');
    const replacement = sourceLines(edit.replacement).join('\n');
    if (lines.slice(edit.startLine - 1, edit.endLine).join('\n') !== before || replacement === before)
      return [suggestion];
    const newline = original.match(/\r\n|\n|\r/)?.[0] ?? '\n';
    const modified = [
      ...lines.slice(0, edit.startLine - 1),
      ...(replacement ? replacement.split('\n') : []),
      ...lines.slice(edit.endLine),
    ].join(newline);
    if (Buffer.byteLength(modified) > limits.fileBytes) return [suggestion];
    return [
      {
        ...suggestion,
        patch: { startLine: edit.startLine, endLine: edit.endLine, replacement },
        refactoredCode: modified,
      },
    ];
  });
}

export function deduplicate(drafts: Draft[]) {
  const seen = new Set<string>();
  const deterministic = new Set<string>();
  const patches = new Map<string, string>();
  return drafts
    .flatMap((draft) => {
      const location = JSON.stringify([draft.path, draft.line, draft.type]);
      const key = JSON.stringify([
        draft.path,
        draft.line,
        draft.endLine,
        draft.type,
        draft.rule ??
          draft.message
            .toLowerCase()
            .replace(/[^\p{L}\p{N}]+/gu, ' ')
            .trim(),
      ]);
      if (seen.has(key) || (draft.source === 'ai' && deterministic.has(location))) return [];
      seen.add(key);
      if (draft.source === 'static') deterministic.add(location);
      const id = createHash('sha256').update(key).digest('hex').slice(0, 20);
      // Keep generated report sizes bounded and prefer focused edits.
      if (draft.refactoredCode) {
        const byteCount = Buffer.byteLength(draft.refactoredCode);
        if (patches.size >= 8 || byteCount > 32 * 1024)
          return [{ ...draft, id, patch: undefined, refactoredCode: undefined }];
        patches.set(id, draft.refactoredCode);
      }
      return [{ ...draft, id }];
    })
    .slice(0, 100);
}

export async function runPipeline(
  prepared: ReturnType<typeof prepareFiles>,
  mode: ReviewMode,
  options: ReviewOptions,
  budget: number,
  signal: AbortSignal,
  id: string,
  gemini?: Gemini,
  strategy: 'hybrid' | 'ai' | 'static' = 'hybrid',
): Promise<ReviewResult> {
  const started = performance.now();
  const graph = buildGraph(prepared.sanitized);
  const context = retrieveContext(prepared.sanitized, graph, prepared.focus, budget, prepared.ranges);
  const drafts: Draft[] = [];
  if (strategy !== 'ai') {
    for (const path of prepared.focus) {
      const parsed = graph.get(path);
      if (parsed)
        drafts.push(
          ...staticFindings(path, parsed, graph)
            .filter(
              (finding) =>
                (mode !== 'debug' || finding.type === 'bug') &&
                inFocus(prepared, path, finding.line, finding.endLine),
            )
            .map((finding) => ({
              ...finding,
              source: 'static' as const,
              verification: 'rule-matched' as const,
            })),
        );
      if (mode !== 'debug')
        for (const line of (prepared.detected.get(path) ?? [])
          .filter((line) => inFocus(prepared, path, line))
          .slice(0, 5)) {
          drafts.push({
            path,
            line,
            endLine: line,
            rule: 'credential-pattern',
            type: 'security',
            severity: 'high',
            message: 'This line matches a credential pattern.',
            suggestion: 'Verify the value and rotate any exposed credential.',
            evidence: 'Credential redacted',
            source: 'static',
            verification: 'rule-matched',
          });
        }
    }
  }
  let model: Awaited<ReturnType<Gemini>>;
  if (gemini && strategy !== 'static' && context.some((file) => file.target)) {
    try {
      model = await gemini(context, mode, options, signal, id);
    } catch {
      signal.throwIfAborted();
      log('gemini.unavailable', { id });
    }
  }
  if (model) drafts.push(...validateModel(model.report, prepared, context, mode));
  const issues = deduplicate(drafts);
  const analysis = {
    files: prepared.sanitized.size,
    parsed: graph.size,
    edges: [...graph.values()].reduce(
      (count, file) => count + file.dependencies.filter((dep) => dep.resolved).length,
      0,
    ),
    contextFiles: new Set(context.map((file) => file.path)).size,
  };
  const ai: ReviewResult['ai'] = {
    status: model ? 'complete' : gemini && strategy !== 'static' ? 'unavailable' : 'disabled',
    tokens: model?.tokens,
  };
  const summary = model
    ? redact(model.report.summary).content
    : `Static checks reported ${issues.length} ${issues.length === 1 ? 'finding' : 'findings'} across ${prepared.focus.length} selected ${prepared.focus.length === 1 ? 'file' : 'files'}.`;
  const overallScore =
    model?.report.overallScore ??
    Math.max(
      0,
      100 - issues.reduce((total, item) => total + { high: 12, medium: 6, low: 2 }[item.severity], 0),
    );
  log('review.complete', {
    id,
    durationMs: Math.round(performance.now() - started),
    ...analysis,
    findings: issues.length,
    ai: ai.status,
    tokens: ai.tokens,
  });
  return { issues, analysis, ai, summary, overallScore };
}
