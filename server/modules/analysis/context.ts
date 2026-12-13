import { sourceLines } from '../../../shared/files.ts';
import type { SourceFile, SourceRange } from '../../../shared/review.ts';
import type { ParsedFile } from './ast.ts';

export interface Excerpt {
  path: string;
  target: boolean;
  startLine: number;
  endLine: number;
  content: string;
  changedLines?: SourceRange[];
}

export function retrieveContext(
  files: Map<string, SourceFile>,
  graph: Map<string, ParsedFile>,
  targets: string[],
  budget: number,
  ranges = new Map<string, SourceRange[]>(),
) {
  const contexts: Excerpt[] = [];
  let used = 2;
  const targetSet = new Set(targets);
  const terms = new Set<string>();
  const ranking = new Map<string, number>();
  const add = (path: string, value: number) => ranking.set(path, (ranking.get(path) ?? 0) + value);
  for (const target of targets) {
    const parsed = graph.get(target);
    for (const dependency of parsed?.dependencies ?? []) {
      if (dependency.resolved) {
        add(dependency.resolved, 80);
        for (const dependencyOfImport of graph.get(dependency.resolved)?.dependencies ?? []) {
          if (dependencyOfImport.resolved) add(dependencyOfImport.resolved, 10);
        }
      }
      dependency.bindings.forEach((binding) => terms.add(binding.imported));
    }
    parsed?.references.forEach((reference) => terms.add(reference.name));
    parsed?.exports.forEach((name) => terms.add(name));
    for (const word of target.split(/[^\w]+/)) if (word.length > 2) terms.add(word);
  }
  for (const [path, file] of files) {
    if (targetSet.has(path)) continue;
    const parsed = graph.get(path);
    if (parsed?.dependencies.some((dependency) => dependency.resolved && targetSet.has(dependency.resolved)))
      add(path, 40);
    if (/(?:^|\/)(?:tsconfig(?:\.[\w-]+)?\.json|package\.json|jsconfig\.json)$/.test(path)) add(path, 8);
    const words = new Set(file.content.slice(0, 8000).match(/\b[A-Za-z_$][\w$]{2,}\b/g));
    const matches = [...words].filter((word) => terms.has(word)).length;
    if (matches) add(path, Math.min(matches, 8));
    if (!parsed && path.endsWith('.md') && matches > 1) add(path, 2);
  }

  function include(
    path: string,
    startLine: number,
    allowance: number,
    target: boolean,
    changedLines?: SourceRange[],
  ) {
    const file = files.get(path);
    if (!file) return;
    const lines = sourceLines(file.content);
    const row: Excerpt = { path, target, startLine, endLine: startLine - 1, content: '', changedLines };
    const baseSize = Buffer.byteLength(JSON.stringify(row)) + 2;
    let bytes = baseSize;
    const selected: string[] = [];
    for (const line of lines.slice(startLine - 1, startLine + 239)) {
      const lineBytes = Buffer.byteLength(JSON.stringify(line)) + 2;
      if (bytes + lineBytes > allowance) {
        if (!selected.length && target && allowance > bytes + 128)
          selected.push(line.slice(0, Math.floor((allowance - bytes) / 8)));
        break;
      }
      bytes += lineBytes;
      selected.push(line);
    }
    if (!selected.length) return;
    row.endLine = startLine + selected.length - 1;
    row.content = selected.join('\n');
    const size = Buffer.byteLength(JSON.stringify(row)) + 1;
    if (used + size > budget) return;
    used += size;
    contexts.push(row);
  }

  const perTarget = Math.floor((budget * (targets.length === files.size ? 0.97 : 0.7)) / targets.length);
  for (const target of targets) {
    const changed = ranges.get(target)?.slice(0, 4);
    if (!changed?.length) include(target, 1, perTarget, true);
    else
      for (const item of changed)
        include(target, Math.max(1, item.startLine - 3), Math.floor(perTarget / changed.length), true, [
          item,
        ]);
  }
  const ranked = [...ranking]
    .filter(([path]) => !targetSet.has(path))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  for (const [path] of ranked.slice(0, 8)) {
    const symbol = graph.get(path)?.symbols.find((item) => terms.has(item.name));
    include(path, Math.max(1, (symbol?.line ?? 1) - 3), Math.min(2200, budget - used), false);
  }
  for (const target of targets) {
    if (ranges.has(target)) continue;
    const excerpt = contexts.find((item) => item.target && item.path === target);
    if (excerpt) include(target, excerpt.endLine + 1, Math.min(perTarget, budget - used), true);
  }
  return contexts;
}
