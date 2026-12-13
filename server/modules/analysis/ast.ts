import { posix } from 'node:path';
import ts from 'typescript';
import type { SourceFile } from '../../../shared/review.ts';

type SymbolKind = 'function' | 'class' | 'method' | 'variable' | 'type';
export interface SymbolLocation {
  name: string;
  kind: SymbolKind;
  line: number;
  endLine: number;
}
interface ImportBinding {
  name: string;
  imported: string;
  line: number;
}
export interface Dependency {
  specifier: string;
  bindings: ImportBinding[];
  line: number;
  resolved?: string;
  reexport?: boolean;
}
export interface ParsedFile {
  tree: ts.SourceFile;
  symbols: SymbolLocation[];
  references: { name: string; line: number }[];
  dependencies: Dependency[];
  exports: Set<string>;
  incompleteExports: boolean;
  referencesByName: Map<string, number>;
}

const supported = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const extensions = ['', '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json'];
export const lineOf = (tree: ts.SourceFile, position: number) =>
  tree.getLineAndCharacterOfPosition(position).line + 1;
export const isTypeScript = (path: string) => /\.[cm]?tsx?$/i.test(path);

export function parseAst(file: SourceFile): ParsedFile | undefined {
  if (!supported.test(file.path)) return;
  const tree = ts.createSourceFile(file.path, file.content, ts.ScriptTarget.Latest, true);
  const symbols: SymbolLocation[] = [];
  const references: ParsedFile['references'] = [];
  const referencesByName = new Map<string, number>();
  const dependencies: Dependency[] = [];
  const exports = new Set<string>();
  let incompleteExports = false;
  const stack: ts.Node[] = [tree];
  const line = (node: ts.Node) => lineOf(tree, node.getStart(tree));
  const addSymbol = (node: ts.Node, name: string, kind: SymbolKind) => {
    if (symbols.length < 1500)
      symbols.push({ name, kind, line: line(node), endLine: lineOf(tree, node.end) });
  };
  while (stack.length) {
    const node = stack.pop()!;
    if (ts.isIdentifier(node)) referencesByName.set(node.text, (referencesByName.get(node.text) ?? 0) + 1);
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const bindings: ImportBinding[] = [];
      const clause = node.importClause;
      if (clause?.name)
        bindings.push({ name: clause.name.text, imported: 'default', line: line(clause.name) });
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const item of clause.namedBindings.elements)
          bindings.push({
            name: item.name.text,
            imported: item.propertyName?.text ?? item.name.text,
            line: line(item),
          });
      }
      if (clause?.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
        const name = clause.namedBindings.name;
        bindings.push({ name: name.text, imported: '*', line: line(name) });
      }
      dependencies.push({ specifier: node.moduleSpecifier.text, bindings, line: line(node) });
    }
    if (ts.isExportDeclaration(node)) {
      if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const item of node.exportClause.elements) exports.add(item.name.text);
      } else if (node.exportClause) exports.add(node.exportClause.name.text);
      else incompleteExports = true;
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        dependencies.push({
          specifier: node.moduleSpecifier.text,
          bindings: [],
          line: line(node),
          reexport: true,
        });
      }
    }
    if (ts.isExportAssignment(node)) {
      if (node.isExportEquals) incompleteExports = true;
      else exports.add('default');
    }
    if (ts.isCallExpression(node)) {
      const expression = node.expression;
      if (
        references.length < 1500 &&
        (ts.isIdentifier(expression) || ts.isPropertyAccessExpression(expression))
      ) {
        references.push({
          name: ts.isIdentifier(expression) ? expression.text : expression.name.text,
          line: line(node),
        });
      }
      const argument = node.arguments[0];
      if (
        argument &&
        ts.isStringLiteralLike(argument) &&
        (expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(expression) && expression.text === 'require'))
      ) {
        dependencies.push({ specifier: argument.text, bindings: [], line: line(node) });
      }
    }
    if (
      (ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isEnumDeclaration(node)) &&
      node.name
    ) {
      addSymbol(
        node,
        node.name.text,
        ts.isFunctionDeclaration(node) ? 'function' : ts.isClassDeclaration(node) ? 'class' : 'type',
      );
      if (
        node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) &&
        !node.modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)
      )
        exports.add(node.name.text);
    }
    if (
      ts.canHaveModifiers(node) &&
      ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)
    )
      exports.add('default');
    if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) addSymbol(node, node.name.text, 'method');
    if (ts.isVariableDeclaration(node)) {
      const exported =
        ts.isVariableStatement(node.parent.parent) &&
        node.parent.parent.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
      if (ts.isIdentifier(node.name)) {
        const initializer = node.initializer;
        addSymbol(
          node,
          node.name.text,
          initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))
            ? 'function'
            : 'variable',
        );
        if (exported) exports.add(node.name.text);
      } else if (exported) incompleteExports = true;
    }
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      /^(?:module\.exports|exports\.)/.test(node.left.getText(tree))
    )
      incompleteExports = true;
    ts.forEachChild(node, (child) => {
      stack.push(child);
    });
  }
  return {
    tree,
    symbols: symbols.sort((a, b) => a.line - b.line),
    references,
    dependencies,
    exports,
    incompleteExports,
    referencesByName,
  };
}

export function buildGraph(files: Map<string, SourceFile>) {
  const graph = new Map<string, ParsedFile>();
  const configs = new Map<string, { base: string; paths: [string, string[]][] }>();
  for (const file of files.values()) {
    try {
      if (/(^|\/)tsconfig\.json$/.test(file.path)) {
        const config = ts.parseConfigFileTextToJson(file.path, file.content);
        const options: unknown = config.config?.compilerOptions;
        if (!config.error && options && typeof options === 'object') {
          const { baseUrl, paths } = options as { baseUrl?: unknown; paths?: unknown };
          if (paths && typeof paths === 'object') {
            const mappings = Object.entries(paths)
              .slice(0, 40)
              .flatMap(([key, value]): [string, string[]][] =>
                Array.isArray(value) && value.every((candidate) => typeof candidate === 'string')
                  ? [[key, value.slice(0, 8)]]
                  : [],
              );
            const directory = posix.dirname(file.path);
            configs.set(directory, {
              base: posix.join(directory, typeof baseUrl === 'string' ? baseUrl : '.'),
              paths: mappings,
            });
          }
        }
      }
      const parsed = parseAst(file);
      if (parsed) graph.set(file.path, parsed);
    } catch {
      /* Text context remains available when a parser cannot handle a file. */
    }
  }
  function resolve(base: string) {
    const stripped = base.replace(/\.[cm]?jsx?$/, '');
    return [
      base,
      ...extensions.map((extension) => stripped + extension),
      ...extensions.slice(1).map((extension) => posix.join(base, 'index' + extension)),
    ].find((candidate) => files.has(candidate));
  }
  for (const [path, parsed] of graph) {
    const directory = posix.dirname(path);
    const config = [...configs.entries()]
      .filter(([scope]) => scope === '.' || directory === scope || directory.startsWith(scope + '/'))
      .sort((a, b) => b[0].length - a[0].length)[0]?.[1];
    for (const dependency of parsed.dependencies) {
      if (dependency.specifier.startsWith('.')) {
        dependency.resolved = resolve(posix.normalize(posix.join(directory, dependency.specifier)));
        continue;
      }
      if (!config) continue;
      for (const [pattern, targets] of config.paths) {
        const star = pattern.indexOf('*');
        const prefix = star < 0 ? pattern : pattern.slice(0, star);
        const suffix = star < 0 ? '' : pattern.slice(star + 1);
        const name = dependency.specifier;
        if (
          star < 0
            ? name !== prefix
            : !name.startsWith(prefix) ||
              !name.endsWith(suffix) ||
              name.length < prefix.length + suffix.length
        )
          continue;
        const middle = name.slice(prefix.length, name.length - suffix.length);
        dependency.resolved = targets
          .map((target) =>
            resolve(
              posix.join(
                config.base,
                target.replace('*', () => middle),
              ),
            ),
          )
          .find(Boolean);
        if (dependency.resolved) break;
      }
    }
  }
  return graph;
}
