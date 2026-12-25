import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { parse as parseVueSfc } from '@vue/compiler-sfc';
import { createProjectModuleResolver, scriptExtensions } from '@daoyuan/build-analysis/module-resolver';

export type ImportEdge = {
  from: string;
  to: string | null;
  specifier: string;
  typeOnly: boolean;
  dynamic: boolean;
  line: number;
};

export type ImportGraphNode = {
  file: string;
  directives: ReadonlySet<string>;
  imports: readonly ImportEdge[];
  environmentVariables: ReadonlySet<string>;
  hasDynamicEnvironmentAccess: boolean;
};

export type ImportGraph = {
  projectRoot: string;
  nodes: ReadonlyMap<string, ImportGraphNode>;
};

export type BuildImportGraphOptions = {
  projectRoot: string;
  tsconfigPath?: string;
  sourceRoots?: readonly string[];
};

const sourceExtensions = new Set<string>([...scriptExtensions, '.vue']);

const moduleResourceExtensions = new Set([
  '.css',
  '.json',
  '.svg',
  '.png',
  '.webp',
  '.jpg',
  '.jpeg',
  '.woff',
  '.woff2',
]);

export function buildImportGraph({
  projectRoot,
  tsconfigPath = 'tsconfig.json',
  sourceRoots = ['src', 'scripts'],
}: BuildImportGraphOptions): ImportGraph {
  const absoluteRoot = path.resolve(projectRoot);
  const resolver = createProjectModuleResolver(absoluteRoot, tsconfigPath);
  const files = sourceRoots.flatMap((sourceRoot) => collectProductionSources(
    path.resolve(absoluteRoot, sourceRoot),
  ));
  const nodes = new Map<string, ImportGraphNode>();

  for (const file of files.sort()) {
    if (!sourceExtensions.has(path.extname(file))) {
      nodes.set(file, {
        file,
        directives: new Set(),
        imports: [],
        environmentVariables: new Set(),
        hasDynamicEnvironmentAccess: false,
      });
      continue;
    }
    const sourceText = fs.readFileSync(file, 'utf8');
    const parsedSource = parseGraphSource(file, sourceText);
    nodes.set(file, {
      file,
      directives: parsedSource.directives,
      imports: parsedSource.references.map((reference) => ({
        from: file,
        to: resolver.resolveLocalModule(file, reference.specifier),
        ...reference,
      })),
      environmentVariables: parsedSource.environmentVariables,
      hasDynamicEnvironmentAccess: parsedSource.hasDynamicEnvironmentAccess,
    });
  }

  return { projectRoot: absoluteRoot, nodes };
}

export function projectRelativePath(graph: ImportGraph, file: string): string {
  return path.relative(graph.projectRoot, file).split(path.sep).join('/');
}

function collectProductionSources(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  const output: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.next' || entry.name.startsWith('.')) {
        continue;
      }
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '__fixtures__' && entry.name !== '__tests__') visit(target);
        continue;
      }
      if (isProductionSource(target)) output.push(path.resolve(target));
    }
  };
  visit(root);
  return output;
}

function isProductionSource(file: string): boolean {
  // Nested TypeScript project metadata is not a runtime JSON module.
  if (path.basename(file) === 'tsconfig.json') return false;
  const extension = path.extname(file);
  if (!sourceExtensions.has(extension) && !moduleResourceExtensions.has(extension)) return false;
  if (/\.d\.[cm]?ts$/u.test(file)) return false;
  return !/\.(?:test|spec)\.(?:[cm]?[jt]sx?|vue)$/u.test(file);
}

type ParsedModuleReference = Omit<ImportEdge, 'from' | 'to'>;

/** Module facts for one file, including tests, which `buildImportGraph` does not collect. */
export function readModuleFacts(file: string): Readonly<{
  references: readonly ParsedModuleReference[];
  readsProcessArgv: boolean;
}> {
  const { references, readsProcessArgv } = parseGraphSource(file, fs.readFileSync(file, 'utf8'));
  return { references, readsProcessArgv };
}

/** The parsed tree of one script, with parent pointers, and its imports; not for Vue components. */
export function readModuleSource(file: string): Readonly<{
  source: ts.SourceFile;
  references: readonly ParsedModuleReference[];
}> {
  const source = parseScript(file, fs.readFileSync(file, 'utf8'), scriptKindFor(file));
  return { source, references: collectScriptFacts(source).references };
}

function parseScript(file: string, content: string, kind: ts.ScriptKind): ts.SourceFile {
  return ts.createSourceFile(file, content, {
    languageVersion: ts.ScriptTarget.Latest,
    // Graph facts do not consume JSDoc nodes or type-checking metadata.
    jsDocParsingMode: ts.JSDocParsingMode.ParseNone,
  }, true, kind);
}

function parseGraphSource(file: string, text: string) {
  const references: ParsedModuleReference[] = [];
  const directives = new Set<string>();
  const environmentVariables = new Set<string>();
  let hasDynamicEnvironmentAccess = false;
  let readsProcessArgv = false;
  const addScript = (content: string, kind: ts.ScriptKind, lineOffset = 0) => {
    const script = parseScript(file, content, kind);
    const facts = collectScriptFacts(script);
    references.push(...facts.references.map((reference) => ({
      ...reference, line: reference.line + lineOffset,
    })));
    for (const directive of collectDirectives(script)) directives.add(directive);
    for (const name of facts.environmentVariables) environmentVariables.add(name);
    hasDynamicEnvironmentAccess ||= facts.hasDynamicEnvironmentAccess;
    readsProcessArgv ||= facts.readsProcessArgv;
  };

  if (path.extname(file) === '.vue') {
    const { descriptor, errors } = parseVueSfc(text, { filename: file });
    if (errors.length) {
      throw new Error(`Cannot analyze Vue component ${file}: ${errors.map((error) => typeof error === 'string' ? error : error.message).join('; ')}`);
    }
    for (const block of [descriptor.script, descriptor.scriptSetup]) {
      if (!block) continue;
      if (block.src) references.push({ specifier: block.src, typeOnly: false, dynamic: false, line: block.loc.start.line });
      if (block.lang && !['js', 'jsx', 'ts', 'tsx'].includes(block.lang)) {
        throw new Error(`Cannot analyze Vue script language ${block.lang} in ${file}`);
      }
      addScript(block.content, scriptKindFor(`script.${block.lang ?? 'js'}`), block.loc.start.line - 1);
    }
    // These blocks also produce static file imports in the Vue compiler.
    for (const block of [descriptor.template, ...descriptor.styles]) {
      if (block?.src) references.push({ specifier: block.src, typeOnly: false, dynamic: false, line: block.loc.start.line });
    }
  } else addScript(text, scriptKindFor(file));
  return { references, directives, environmentVariables, hasDynamicEnvironmentAccess, readsProcessArgv };
}

function collectScriptFacts(sourceFile: ts.SourceFile) {
  const imports: ParsedModuleReference[] = [];
  const environmentVariables = new Set<string>();
  let hasDynamicEnvironmentAccess = false;
  let readsProcessArgv = false;
  const add = (
    moduleSpecifier: ts.StringLiteralLike,
    typeOnly: boolean,
    dynamic: boolean,
  ): void => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(moduleSpecifier.getStart(sourceFile));
    imports.push({
      specifier: moduleSpecifier.text,
      typeOnly,
      dynamic,
      line: line + 1,
    });
  };

  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteralLike(statement.moduleSpecifier)) {
      add(statement.moduleSpecifier, isTypeOnlyImport(statement), false);
    } else if (
      ts.isExportDeclaration(statement)
      && statement.moduleSpecifier
      && ts.isStringLiteralLike(statement.moduleSpecifier)
    ) {
      add(statement.moduleSpecifier, isTypeOnlyExport(statement), false);
    } else if (
      ts.isImportEqualsDeclaration(statement)
      && ts.isExternalModuleReference(statement.moduleReference)
      && statement.moduleReference.expression
      && ts.isStringLiteralLike(statement.moduleReference.expression)
    ) {
      add(statement.moduleReference.expression, statement.isTypeOnly, false);
    }
  }

  const visit = (node: ts.Node): void => {
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Worker') {
      // Vite emits this URL as a separate module entry. An ordinary asset URL is not a module edge.
      const url = node.arguments?.[0];
      if (url && ts.isNewExpression(url) && ts.isIdentifier(url.expression) && url.expression.text === 'URL') {
        const [specifier, base] = url.arguments ?? [];
        if (specifier && ts.isStringLiteralLike(specifier) && base?.getText(sourceFile) === 'import.meta.url') {
          add(specifier, false, true);
        }
      }
    } else if (
      ts.isCallExpression(node)
      && node.arguments.length === 1
      && ts.isStringLiteralLike(node.arguments[0])
      && (node.expression.kind === ts.SyntaxKind.ImportKeyword || isRequireCall(node))
    ) {
      add(node.arguments[0], false, true);
    } else if (
      ts.isImportTypeNode(node)
      && ts.isLiteralTypeNode(node.argument)
      && ts.isStringLiteralLike(node.argument.literal)
    ) {
      add(node.argument.literal, true, true);
    }
    if (ts.isPropertyAccessExpression(node) && isProcessEnv(node.expression)) {
      environmentVariables.add(node.name.text);
    } else if (ts.isElementAccessExpression(node) && isProcessEnv(node.expression)) {
      if (node.argumentExpression && ts.isStringLiteralLike(node.argumentExpression)) {
        environmentVariables.add(node.argumentExpression.text);
      } else {
        hasDynamicEnvironmentAccess = true;
      }
    } else if (isProcessEnv(node) && !isNestedEnvironmentBase(node)) {
      hasDynamicEnvironmentAccess = true;
    }
    if (isProcessArgv(node)) readsProcessArgv = true;
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);

  return { references: imports, environmentVariables, hasDynamicEnvironmentAccess, readsProcessArgv };
}

function isTypeOnlyImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  if (clause.name || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) return false;
  return clause.namedBindings.elements.length > 0
    && clause.namedBindings.elements.every((element) => element.isTypeOnly);
}

function isTypeOnlyExport(node: ts.ExportDeclaration): boolean {
  if (node.isTypeOnly) return true;
  if (!node.exportClause || !ts.isNamedExports(node.exportClause)) return false;
  return node.exportClause.elements.length > 0
    && node.exportClause.elements.every((element) => element.isTypeOnly);
}

function isRequireCall(node: ts.CallExpression): boolean {
  return ts.isIdentifier(node.expression) && node.expression.text === 'require';
}

function collectDirectives(sourceFile: ts.SourceFile): ReadonlySet<string> {
  const directives = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    directives.add(statement.expression.text);
  }
  return directives;
}

function isProcessEnv(node: ts.Node): node is ts.PropertyAccessExpression {
  return ts.isPropertyAccessExpression(node)
    && node.name.text === 'env'
    && ts.isIdentifier(node.expression)
    && node.expression.text === 'process';
}

function isProcessArgv(node: ts.Node): node is ts.PropertyAccessExpression {
  return ts.isPropertyAccessExpression(node)
    && node.name.text === 'argv'
    && ts.isIdentifier(node.expression)
    && node.expression.text === 'process';
}

function isNestedEnvironmentBase(node: ts.PropertyAccessExpression): boolean {
  const parent = node.parent;
  return (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent))
    && parent.expression === node;
}

function scriptKindFor(file: string): ts.ScriptKind {
  if (/\.[cm]?tsx$/u.test(file)) return ts.ScriptKind.TSX;
  if (/\.[cm]?jsx$/u.test(file)) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/u.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}
