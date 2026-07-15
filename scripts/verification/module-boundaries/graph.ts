import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { createProjectModuleResolver } from './resolver';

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

const sourceExtensions = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
]);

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
  tsconfigPath = 'tsconfig.next.json',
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
    const sourceFile = ts.createSourceFile(
      file,
      sourceText,
      ts.ScriptTarget.Latest,
      true,
      scriptKindFor(file),
    );
    const references = collectModuleReferences(sourceFile);
    const environment = collectEnvironmentAccesses(sourceFile);
    nodes.set(file, {
      file,
      directives: collectDirectives(sourceFile),
      imports: references.map((reference) => ({
        from: file,
        to: resolver.resolveLocalModule(file, reference.specifier),
        ...reference,
      })),
      environmentVariables: environment.names,
      hasDynamicEnvironmentAccess: environment.dynamic,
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
  const extension = path.extname(file);
  if (!sourceExtensions.has(extension) && !moduleResourceExtensions.has(extension)) return false;
  if (/\.d\.[cm]?ts$/u.test(file)) return false;
  return !/\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(file);
}

type ParsedModuleReference = Omit<ImportEdge, 'from' | 'to'>;

function collectModuleReferences(sourceFile: ts.SourceFile): ParsedModuleReference[] {
  const imports: ParsedModuleReference[] = [];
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
    if (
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
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);

  return imports;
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

function collectEnvironmentAccesses(sourceFile: ts.SourceFile): {
  names: ReadonlySet<string>;
  dynamic: boolean;
} {
  const names = new Set<string>();
  let dynamic = false;
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && isProcessEnv(node.expression)) {
      names.add(node.name.text);
    } else if (ts.isElementAccessExpression(node) && isProcessEnv(node.expression)) {
      if (node.argumentExpression && ts.isStringLiteralLike(node.argumentExpression)) {
        names.add(node.argumentExpression.text);
      } else {
        dynamic = true;
      }
    } else if (isProcessEnv(node) && !isNestedEnvironmentBase(node)) {
      dynamic = true;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
  return { names, dynamic };
}

function isProcessEnv(node: ts.Node): node is ts.PropertyAccessExpression {
  return ts.isPropertyAccessExpression(node)
    && node.name.text === 'env'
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
