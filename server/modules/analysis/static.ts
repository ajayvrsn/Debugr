import ts from 'typescript';
import type { CodeIssue } from '../../../shared/review.ts';
import { sourceLines } from '../../../shared/files.ts';
import { isTypeScript, lineOf, type ParsedFile } from './ast.ts';

type Draft = Omit<CodeIssue, 'id' | 'source' | 'verification'>;

export function staticFindings(path: string, parsed: ParsedFile, graph: Map<string, ParsedFile>) {
  const output: Draft[] = [];
  const { tree } = parsed;
  const lines = sourceLines(tree.text);
  function add(
    line: number,
    rule: string,
    type: Draft['type'],
    message: string,
    suggestion: string,
    relatedPaths?: string[],
  ) {
    if (output.length >= 60) return;
    output.push({
      path,
      line,
      endLine: line,
      rule,
      type,
      severity: type === 'security' ? 'high' : 'medium',
      message,
      suggestion,
      evidence: lines[line - 1]?.trim().slice(0, 250) ?? '',
      relatedPaths,
    });
  }
  for (const dependency of parsed.dependencies) {
    const remote = dependency.resolved && graph.get(dependency.resolved);
    for (const binding of dependency.bindings) {
      if (binding.name !== 'React' && parsed.referencesByName.get(binding.name) === 1) {
        add(
          binding.line,
          'unused-import',
          'style',
          `Imported binding ${binding.name} is unused.`,
          'Remove the binding, or use it where required.',
        );
      }
      if (
        remote &&
        dependency.resolved &&
        isTypeScript(dependency.resolved) &&
        !remote.incompleteExports &&
        binding.imported !== '*' &&
        binding.imported !== 'default' &&
        !remote.exports.has(binding.imported)
      ) {
        add(
          binding.line,
          'missing-export',
          'bug',
          `The imported name ${binding.imported} is absent from the source module exports.`,
          'Use an exported name or export the intended symbol.',
          [dependency.resolved],
        );
      }
    }
  }
  const fsBindings = parsed.dependencies
    .filter((dep) => /^(?:node:)?fs$/.test(dep.specifier))
    .flatMap((dep) => dep.bindings);
  const sync =
    /^(?:readFile|writeFile|appendFile|readdir|stat|mkdir|access|realpath|copyFile|unlink|exists)Sync$/;
  const stack: ts.Node[] = [tree];
  while (stack.length && output.length < 60) {
    const node = stack.pop()!;
    const line = lineOf(tree, node.getStart(tree));
    if (ts.isDebuggerStatement(node))
      add(
        line,
        'debugger',
        'style',
        'A debugger statement remains in the source.',
        'Remove the debugger statement before shipping.',
      );
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      ts.isVariableStatement(node.parent.parent) &&
      ts.isBlock(node.parent.parent.parent) &&
      parsed.referencesByName.get(node.name.text) === 1
    ) {
      add(
        line,
        'unused-local',
        'style',
        `Local variable ${node.name.text} is unused.`,
        'Remove the unused binding while preserving any necessary initializer side effects.',
      );
    }
    if (
      ts.isCatchClause(node) &&
      node.block.statements.length === 0 &&
      !node.block.getText(tree).includes('//') &&
      !node.block.getText(tree).includes('/*')
    ) {
      add(
        line,
        'empty-catch',
        'bug',
        'The empty catch block discards the error.',
        'Handle the failure, document why it is safe to ignore, or let it propagate.',
      );
    }
    if (
      (ts.isCallExpression(node) || ts.isNewExpression(node)) &&
      ts.isIdentifier(node.expression) &&
      ['eval', 'Function'].includes(node.expression.text) &&
      !parsed.symbols.some((symbol) => symbol.name === node.expression.getText(tree))
    ) {
      add(
        line,
        'dynamic-code',
        'security',
        'This call can evaluate text as JavaScript.',
        'Replace dynamic evaluation with explicit operations over validated data.',
      );
    }
    if (ts.isCallExpression(node)) {
      const expression = node.expression;
      if (
        (ts.isIdentifier(expression) &&
          fsBindings.some((binding) => binding.name === expression.text && sync.test(binding.imported))) ||
        (ts.isPropertyAccessExpression(expression) &&
          sync.test(expression.name.text) &&
          fsBindings.some(
            (binding) =>
              binding.name === expression.expression.getText(tree) &&
              ['*', 'default'].includes(binding.imported),
          ))
      ) {
        add(
          line,
          'sync-file-io',
          'performance',
          'Synchronous filesystem I/O blocks the Node.js event loop.',
          'Use the asynchronous API when this code runs on a request path.',
        );
      }
    }
    if (ts.isBlock(node)) {
      const statements = node.statements;
      const end = statements.findIndex(
        (statement) => ts.isReturnStatement(statement) || ts.isThrowStatement(statement),
      );
      const later = end >= 0 ? statements[end + 1] : undefined;
      if (later && !ts.isFunctionDeclaration(later)) {
        add(
          lineOf(tree, later.getStart(tree)),
          'unreachable',
          'bug',
          'This statement follows an unconditional return or throw in the same block.',
          'Remove it or move it before the control-flow exit.',
        );
      }
    }
    ts.forEachChild(node, (child) => {
      stack.push(child);
    });
  }
  return output;
}
