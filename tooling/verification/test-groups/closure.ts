import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { readModuleFacts } from '@daoyuan/build-analysis/import-graph';
import type { ProjectModuleResolver } from '@daoyuan/build-analysis/module-resolver';

/**
 * What a group of unit suites loads: the repository files reachable from its
 * suites and the Vitest configuration, and the files that read or start
 * something no import names, which keep their suites in the ungrouped `unit`
 * task. Paths are repository-relative; installed packages are not followed.
 */
export type SuiteClosure = Readonly<{
  files: ReadonlySet<string>;
  /** Repository-relative file → why its suites cannot be grouped. */
  unsafe: ReadonlyMap<string, readonly string[]>;
}>;

// Calls that read the file system or start a process. Writing and removing
// a temporary file is safe; a test that reads one back is not, since no
// static analysis can tell which file it reads.
const nodeModules = (...names: string[]) => new Set(names.flatMap((name) => [name, `node:${name}`]));
const fileSystem = nodeModules('fs', 'fs/promises');
const processes = nodeModules('child_process');
const readers = /^(?:access|createReadStream|exists|glob|lstat|opendir|read|readFile|readdir|readlink|realpath|stat|statfs|watch|watchFile)(?:Sync)?$/u;
const unsafeExport = (module: string, name: string) => processes.has(module) || (fileSystem.has(module) && readers.test(name));
// Vitest calls that load the module a specifier names.
const loadingCalls = new Set(['mock', 'doMock', 'importActual', 'importMock', 'unmock', 'doUnmock']);

type Context = Readonly<{
  repository: string;
  workspace: string;
  resolver: ProjectModuleResolver;
}>;

function calleeName(expression: ts.Expression): string | undefined {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return undefined;
}

/** Local names of reading `fs` and `child_process` exports, and of the modules themselves by module. */
function unsafeBindings(source: ts.SourceFile): { functions: Set<string>; modules: Map<string, string> } {
  const functions = new Set<string>();
  const modules = new Map<string, string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteralLike(statement.moduleSpecifier)) continue;
    const module = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (!(fileSystem.has(module) || processes.has(module)) || clause === undefined || clause.isTypeOnly) continue;
    if (clause.name) modules.set(clause.name.text, module);
    const bindings = clause.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) modules.set(bindings.name.text, module);
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if (!element.isTypeOnly && unsafeExport(module, (element.propertyName ?? element.name).text)) functions.add(element.name.text);
      }
    }
  }
  return { functions, modules };
}

function stringLiterals(node: ts.Node): string[] {
  const values: string[] = [];
  const visit = (child: ts.Node): void => {
    if (ts.isStringLiteralLike(child)) values.push(child.text);
    ts.forEachChild(child, visit);
  };
  visit(node);
  return values;
}

function isImportMetaUrl(node: ts.Node | undefined): boolean {
  return node !== undefined && ts.isPropertyAccessExpression(node) && node.name.text === 'url'
    && ts.isMetaProperty(node.expression) && node.expression.name.text === 'meta';
}

/**
 * A literal that names a file: a module specifier, a path relative to the
 * workspace such as `src/proxy.ts`, or one relative to the repository.
 */
function resolveLiteral(context: Context, from: string, literal: string): string[] {
  if (literal.length === 0 || literal.includes('\n')) return [];
  const module = context.resolver.resolveLocalModule(from, literal);
  if (module !== null) return [path.resolve(context.repository, module)];
  if (!/^[\w@.[\]()-]+\//u.test(literal) || literal.startsWith('node:')) return [];
  for (const base of [context.workspace, context.repository]) {
    const target = path.resolve(base, literal);
    if (target.startsWith(context.repository + path.sep) && existsSync(target) && statSync(target).isFile()) return [target];
  }
  return [];
}

/** The files one source loads, and the calls that make its suites ungroupable. */
function edgesOf(context: Context, file: string): { targets: string[]; unsafe: string[] } {
  const targets = readModuleFacts(file).references
    .filter(({ typeOnly }) => !typeOnly)
    .map(({ specifier }) => context.resolver.resolveLocalModule(file, specifier))
    .filter((target): target is string => target !== null)
    .map((target) => path.resolve(context.repository, target));
  const unsafe: string[] = [];
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const bound = unsafeBindings(source);
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const name = calleeName(node.expression);
      const dynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const callee = node.expression;
      const member = ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)
        ? { module: bound.modules.get(callee.expression.text), name: callee.name.text }
        : undefined;
      if ((ts.isIdentifier(callee) && bound.functions.has(callee.text))
        || (member?.module !== undefined && unsafeExport(member.module, member.name))) {
        unsafe.push(`calls ${name}`);
      }
      if (dynamic || (name !== undefined && loadingCalls.has(name))) {
        const argument = node.arguments[0];
        const loaded = argument === undefined
          ? []
          : stringLiterals(argument).flatMap((literal) => resolveLiteral(context, file, literal));
        // A computed specifier must still name the file it loads.
        if (argument !== undefined && !ts.isStringLiteralLike(argument) && loaded.length === 0) {
          unsafe.push(`loads a computed module at line ${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
        }
        targets.push(...loaded);
      }
    }
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'URL'
      && node.arguments?.length === 2 && ts.isStringLiteralLike(node.arguments[0]!) && isImportMetaUrl(node.arguments[1])) {
      const target = path.resolve(path.dirname(file), node.arguments[0].text);
      // A directory is a base for paths no literal names.
      if (existsSync(target) && statSync(target).isDirectory()) unsafe.push(`names the directory ${node.arguments[0].text}`);
      else if (existsSync(target)) targets.push(target);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { targets, unsafe };
}

const sourceFile = /\.(?:[cm]?[jt]sx?)$/u;

/** Each source's edges, shared by the closures of one workspace. */
export type ClosureMemo = Map<string, ReturnType<typeof edgesOf>>;

/**
 * The closure of `entries`, absolute paths inside `workspace`. Files of other
 * workspaces are followed for their imports; their own file reads belong to
 * their package and its Turbo inputs, so only this workspace's are unsafe.
 */
export function suiteClosure(
  context: Context,
  entries: readonly string[],
  memo: ClosureMemo = new Map(),
): SuiteClosure {
  const seen = new Set(entries);
  const pending = [...entries];
  const unsafe = new Map<string, readonly string[]>();
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (!sourceFile.test(file) || file.includes(`${path.sep}node_modules${path.sep}`)) continue;
    let edges = memo.get(file);
    if (edges === undefined) {
      edges = edgesOf(context, file);
      memo.set(file, edges);
    }
    const relative = path.relative(context.repository, file);
    if (edges.unsafe.length > 0 && file.startsWith(context.workspace + path.sep)) unsafe.set(relative, edges.unsafe);
    for (const target of edges.targets) {
      if (seen.has(target) || target.includes(`${path.sep}node_modules${path.sep}`)) continue;
      seen.add(target);
      pending.push(target);
    }
  }
  const files = new Set([...seen]
    .filter((file) => !file.includes(`${path.sep}node_modules${path.sep}`))
    .map((file) => path.relative(context.repository, file).split(path.sep).join('/')));
  return { files, unsafe };
}

/**
 * The files a Vitest configuration names by string: setup files, alias
 * targets and the shared configuration it builds on, with their imports.
 * A shared configuration names its own setup files by string too, so the
 * files it names are followed the same way.
 */
export function configurationEntries(context: Context, configuration: string, seen = new Set<string>()): string[] {
  if (seen.has(configuration)) return [];
  seen.add(configuration);
  const source = ts.createSourceFile(configuration, readFileSync(configuration, 'utf8'), ts.ScriptTarget.Latest, true);
  return [configuration, ...stringLiterals(source)
    .flatMap((literal) => resolveLiteral(context, configuration, literal))
    // Suites the configuration lists, such as probes, are not shared setup.
    .filter((file) => !/\.test\.[cm]?[jt]sx?$/u.test(file))
    .flatMap((file) => sourceFile.test(file) && !file.includes(`${path.sep}node_modules${path.sep}`)
      ? configurationEntries(context, file, seen)
      : [file])];
}
