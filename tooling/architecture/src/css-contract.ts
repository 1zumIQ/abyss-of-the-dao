import fs from 'node:fs';
import path from 'node:path';
import postcss, { type AtRule, type ChildNode } from 'postcss';
import ts from 'typescript';
import { assertProjectLocalBuildDir } from './next-build';
import { assertFreshNextBuild } from './routes';
import {
  compareCodeUnits,
  listFiles,
  sha256,
  stableJson,
  toJsonValue,
  type JsonValue,
} from './shared';

type CssCounts = {
  rules: number;
  declarations: number;
  media: number;
  layers: number;
  keyframes: number;
};

type CssImportContract =
  | { kind: 'external'; params: string }
  | { kind: 'project'; params: string; path: string };

type CssSourceComposition = {
  entry: string;
  orderedImports: CssImportContract[];
};

type NormalizedCssNode =
  | {
    type: 'declaration';
    property: string;
    value: string;
    important: boolean;
  }
  | {
    type: 'rule';
    selector: string;
    nodes: NormalizedCssNode[];
  }
  | {
    type: 'at-rule';
    name: string;
    params: string;
    nodes: NormalizedCssNode[];
  };

const mergeableCssContainerAtRules = new Set([
  'container',
  'document',
  'layer',
  'media',
  'scope',
  'supports',
]);

export function extractCssContractBaseline(projectRoot: string, buildDir: string): JsonValue {
  const resolvedBuildDir = assertProjectLocalBuildDir(projectRoot, buildDir);
  assertFreshNextBuild(projectRoot, [
    path.join(resolvedBuildDir, 'BUILD_ID'),
    path.join(resolvedBuildDir, 'app-path-routes-manifest.json'),
    path.join(resolvedBuildDir, 'routes-manifest.json'),
    path.join(resolvedBuildDir, 'prerender-manifest.json'),
  ]);
  const source = discoverGlobalCssContract(projectRoot);
  const compiled = extractCompiledCssContract(resolvedBuildDir);

  return toJsonValue({
    schemaVersion: 2,
    source,
    compiled,
  });
}

export function discoverGlobalCssContract(projectRoot: string): CssSourceComposition {
  const entryPath = discoverGlobalCssEntry(projectRoot);
  const composition = discoverGlobalCssComposition(projectRoot, entryPath);
  assertGlobalCssLeafClosure(projectRoot, entryPath, composition);
  return composition;
}

export function discoverGlobalCssComposition(
  projectRoot: string,
  entryPath = discoverGlobalCssEntry(projectRoot),
): CssSourceComposition {
  const resolvedProjectRoot = path.resolve(projectRoot);
  const resolvedEntryPath = path.resolve(entryPath);
  assertProjectCssPath(resolvedProjectRoot, resolvedEntryPath, 'Global CSS entry');

  const root = postcss.parse(fs.readFileSync(resolvedEntryPath, 'utf8'), { from: resolvedEntryPath });
  const orderedImports: CssImportContract[] = [];
  const importedKeys = new Set<string>();

  for (const node of root.nodes) {
    if (node.type === 'comment') continue;
    if (node.type !== 'atrule' || node.name.toLowerCase() !== 'import') {
      throw new Error('The global CSS entry may contain only top-level @import rules.');
    }

    const params = normalizeCssText(node.params);
    const target = cssImportTarget(node.params);
    if (!target) throw new Error(`Unable to resolve CSS import: ${node.params}.`);

    if (!target.startsWith('.')) {
      assertUniqueCssImport(importedKeys, `external:${params}`, params);
      orderedImports.push({ kind: 'external', params });
      continue;
    }

    const importedPath = path.resolve(path.dirname(resolvedEntryPath), target);
    assertProjectCssPath(resolvedProjectRoot, importedPath, `CSS import ${target}`);
    if (isCssModulePath(importedPath)) {
      throw new Error(`CSS Modules cannot be aggregated as global stylesheets: ${target}.`);
    }
    assertUniqueCssImport(importedKeys, `project:${importedPath}`, target);
    assertLeafCssStylesheet(importedPath);
    orderedImports.push({
      kind: 'project',
      params,
      path: projectRelativeCssPath(resolvedProjectRoot, importedPath),
    });
  }

  return {
    entry: projectRelativeCssPath(resolvedProjectRoot, resolvedEntryPath),
    orderedImports,
  };
}

function assertProjectCssPath(projectRoot: string, pathname: string, label: string): void {
  const relativePath = path.relative(projectRoot, pathname);
  if (
    relativePath === '..'
    || relativePath.startsWith(`..${path.sep}`)
    || path.isAbsolute(relativePath)
  ) {
    throw new Error(`${label} must stay inside the project root.`);
  }
  if (path.extname(pathname).toLowerCase() !== '.css') {
    throw new Error(`${label} must resolve to a CSS file.`);
  }
  if (!fs.existsSync(pathname) || !fs.statSync(pathname).isFile()) {
    throw new Error(`${label} does not exist: ${pathname}.`);
  }
}

function assertUniqueCssImport(importedKeys: Set<string>, key: string, displayName: string): void {
  if (importedKeys.has(key)) throw new Error(`Duplicate CSS import detected: ${displayName}.`);
  importedKeys.add(key);
}

function assertLeafCssStylesheet(pathname: string): void {
  const root = postcss.parse(fs.readFileSync(pathname, 'utf8'), { from: pathname });
  root.walkAtRules((node) => {
    if (node.name.toLowerCase() === 'import') {
      throw new Error(`Nested CSS import is not allowed in aggregated leaf stylesheet: ${pathname}.`);
    }
  });
}

function projectRelativeCssPath(projectRoot: string, pathname: string): string {
  return path.relative(projectRoot, pathname).split(path.sep).join('/');
}

function cssImportTarget(params: string): string | undefined {
  const quoted = /^(['"])(.*?)\1/u.exec(params.trim());
  if (quoted) return quoted[2];
  const url = /^url\(\s*(['"]?)(.*?)\1\s*\)/u.exec(params.trim());
  return url?.[2];
}

export function discoverGlobalCssEntry(projectRoot: string): string {
  const resolvedProjectRoot = path.resolve(projectRoot);
  const sourceRoot = path.join(resolvedProjectRoot, 'src');
  const layoutPath = path.join(sourceRoot, 'app', 'layout.tsx');
  const expectedEntryPath = path.join(sourceRoot, 'app', 'globals.css');
  const imports: Array<{ importer: string; specifier: string }> = [];

  for (const pathname of listFiles(sourceRoot).filter(isProductionTypeScriptPath)) {
    const source = fs.readFileSync(pathname, 'utf8');
    const sourceFile = ts.createSourceFile(
      pathname,
      source,
      ts.ScriptTarget.Latest,
      true,
      pathname.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    for (const statement of sourceFile.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const specifier = statement.moduleSpecifier.text;
      if (!isGlobalCssSpecifier(specifier)) continue;
      imports.push({ importer: pathname, specifier });
    }
  }

  if (
    imports.length !== 1
    || imports[0]?.importer !== layoutPath
    || imports[0].specifier !== './globals.css'
  ) {
    const discovered = imports.map(({ importer, specifier }) => (
      `${projectRelativeCssPath(resolvedProjectRoot, importer)} -> ${specifier}`
    ));
    throw new Error([
      'Production source must have exactly one global CSS import: src/app/layout.tsx -> ./globals.css.',
      ...discovered.map((value) => `- ${value}`),
    ].join('\n'));
  }

  assertProjectCssPath(resolvedProjectRoot, expectedEntryPath, 'Global CSS entry');
  return expectedEntryPath;
}

function isProductionTypeScriptPath(pathname: string): boolean {
  if (!/\.tsx?$/u.test(pathname) || /\.d\.ts$/u.test(pathname)) return false;
  if (/\.(?:test|spec)\.tsx?$/u.test(pathname)) return false;
  const segments = pathname.split(path.sep);
  return !segments.includes('__fixtures__') && !segments.includes('__tests__');
}

function isGlobalCssSpecifier(specifier: string): boolean {
  const pathname = specifier.split(/[?#]/u, 1)[0] ?? '';
  return pathname.endsWith('.css') && !isCssModulePath(pathname);
}

function isCssModulePath(pathname: string): boolean {
  return pathname.toLowerCase().endsWith('.module.css');
}

function assertGlobalCssLeafClosure(
  projectRoot: string,
  entryPath: string,
  composition: CssSourceComposition,
): void {
  const sourceRoot = path.join(path.resolve(projectRoot), 'src');
  const expectedLeaves = listFiles(sourceRoot)
    .filter((pathname) => pathname.endsWith('.css'))
    .filter((pathname) => !isCssModulePath(pathname))
    .filter((pathname) => path.resolve(pathname) !== path.resolve(entryPath));
  const importedLeaves = composition.orderedImports
    .filter((entry): entry is Extract<CssImportContract, { kind: 'project' }> => entry.kind === 'project')
    .map((entry) => path.resolve(projectRoot, entry.path));
  const expectedSet = new Set(expectedLeaves.map((pathname) => path.resolve(pathname)));
  const importedSet = new Set(importedLeaves);
  const orphaned = [...expectedSet].filter((pathname) => !importedSet.has(pathname));
  const outsideSourceClosure = [...importedSet].filter((pathname) => !expectedSet.has(pathname));

  if (orphaned.length === 0 && outsideSourceClosure.length === 0) return;

  throw new Error([
    'Global CSS leaf closure is incomplete.',
    ...orphaned.map((pathname) => `- orphan: ${projectRelativeCssPath(projectRoot, pathname)}`),
    ...outsideSourceClosure.map((pathname) => (
      `- imported outside src non-module CSS closure: ${projectRelativeCssPath(projectRoot, pathname)}`
    )),
  ].join('\n'));
}

export function cssSemanticContract(css: string, from: string): {
  orderedImports: string[];
  ast: JsonValue;
  counts: CssCounts;
  semanticSha256: string;
} {
  const root = postcss.parse(css, { from });
  const orderedImports = root.nodes
    .filter((node): node is AtRule => node.type === 'atrule' && node.name.toLowerCase() === 'import')
    .map((node) => normalizeCssText(node.params));
  const normalizedNodes = normalizeCssNodes(root.nodes);
  const ast = toJsonValue(normalizedNodes);
  const counts = countCssNodes(normalizedNodes);
  return {
    orderedImports,
    ast,
    counts,
    semanticSha256: sha256(stableJson(ast)),
  };
}

function normalizeCssNodes(nodes: readonly ChildNode[]): NormalizedCssNode[] {
  const normalized: NormalizedCssNode[] = [];
  for (const node of nodes) {
    if (node.type === 'comment') continue;
    const current = normalizeCssNode(node);
    const previous = normalized.at(-1);
    if (
      current.type === 'at-rule'
      && previous?.type === 'at-rule'
      && mergeableCssContainerAtRules.has(current.name)
      && current.name === previous.name
      && current.params === previous.params
    ) {
      previous.nodes.push(...current.nodes);
      continue;
    }
    normalized.push(current);
  }
  return normalized;
}

function normalizeCssNode(node: ChildNode): NormalizedCssNode {
  switch (node.type) {
    case 'decl':
      return {
        type: 'declaration',
        property: node.prop,
        value: normalizeCssText(node.value),
        important: node.important,
      };
    case 'rule':
      return {
        type: 'rule',
        selector: normalizeCssText(node.selector),
        nodes: normalizeCssNodes(node.nodes),
      };
    case 'atrule':
      return {
        type: 'at-rule',
        name: node.name.toLowerCase(),
        params: normalizeCssText(node.params),
        nodes: node.nodes ? normalizeCssNodes(node.nodes) : [],
      };
    default:
      throw new Error(`Unsupported CSS node ${node.type}.`);
  }
}

function normalizeCssText(value: string): string {
  let result = '';
  let quote = '';
  let escaped = false;
  let pendingSpace = false;
  for (const character of value.trim()) {
    if (escaped) {
      result += character;
      escaped = false;
      continue;
    }
    if (character === '\\') {
      if (pendingSpace && result) result += ' ';
      pendingSpace = false;
      result += character;
      escaped = true;
      continue;
    }
    if (quote) {
      result += character;
      if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === "'") {
      if (pendingSpace && result) result += ' ';
      pendingSpace = false;
      quote = character;
      result += character;
      continue;
    }
    if (/\s/.test(character)) {
      pendingSpace = true;
      continue;
    }
    if (pendingSpace && result) result += ' ';
    pendingSpace = false;
    result += character;
  }
  return result;
}

function countCssNodes(nodes: readonly NormalizedCssNode[]): CssCounts {
  const counts: CssCounts = { rules: 0, declarations: 0, media: 0, layers: 0, keyframes: 0 };
  const visit = (children: readonly NormalizedCssNode[]): void => {
    for (const node of children) {
      if (node.type === 'rule') counts.rules += 1;
      if (node.type === 'declaration') counts.declarations += 1;
      if (node.type === 'at-rule') {
        if (node.name === 'media') counts.media += 1;
        if (node.name === 'layer') counts.layers += 1;
        if (node.name === 'keyframes' || node.name.endsWith('keyframes')) counts.keyframes += 1;
      }
      if (node.type !== 'declaration') visit(node.nodes);
    }
  };
  visit(nodes);
  return counts;
}

function extractCompiledCssContract(buildDir: string): JsonValue {
  const manifestPaths = listFiles(path.join(buildDir, 'server', 'app'))
    .filter((pathname) => pathname.endsWith('_client-reference-manifest.js'));
  const stylesheetContracts = new Map<string, ReturnType<typeof cssSemanticContract>>();
  const entrypoints: Array<{ stylesheets: string[] }> = [];

  for (const manifestPath of manifestPaths) {
    const entryCssFiles = extractEntryCssFiles(fs.readFileSync(manifestPath, 'utf8'));
    for (const [entry, files] of Object.entries(entryCssFiles)) {
      if (!isProjectSourceEntry(entry)) continue;
      const hashes: string[] = [];
      for (const file of files) {
        if (!file || file.inlined === true || typeof file.path !== 'string') continue;
        const pathname = path.join(buildDir, file.path);
        if (!fs.existsSync(pathname)) throw new Error('A CSS file referenced by the fresh Next build is missing.');
        const contract = cssSemanticContract(fs.readFileSync(pathname, 'utf8'), pathname);
        hashes.push(contract.semanticSha256);
        stylesheetContracts.set(contract.semanticSha256, contract);
      }
      if (hashes.length > 0) {
        entrypoints.push({ stylesheets: hashes });
      }
    }
  }

  if (stylesheetContracts.size === 0) {
    throw new Error('The fresh Next build did not expose a compiled project CSS contract.');
  }

  return toJsonValue({
    entrypoints: deduplicateEntrypoints(entrypoints),
    stylesheets: [...stylesheetContracts.entries()]
      .sort(([left], [right]) => compareCodeUnits(left, right))
      .map(([semanticSha256, contract]) => ({
        semanticSha256,
        counts: contract.counts,
        ast: contract.ast,
      })),
  });
}

function isProjectSourceEntry(entry: string): boolean {
  return entry.includes('/src/') && !entry.includes('/node_modules/');
}

function extractEntryCssFiles(source: string): Record<string, Array<{ path?: unknown; inlined?: unknown }>> {
  const marker = '"entryCSSFiles":';
  const markerIndex = source.indexOf(marker);
  if (markerIndex < 0) return {};
  const start = source.indexOf('{', markerIndex + marker.length);
  if (start < 0) return {};
  let depth = 0;
  let quote = false;
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === '\\' && quote) {
      escaped = true;
      continue;
    }
    if (character === '"') {
      quote = !quote;
      continue;
    }
    if (quote) continue;
    if (character === '{') depth += 1;
    if (character === '}') {
      depth -= 1;
      if (depth === 0) {
        return JSON.parse(source.slice(start, index + 1)) as Record<
          string,
          Array<{ path?: unknown; inlined?: unknown }>
        >;
      }
    }
  }
  throw new Error('Unable to parse entryCSSFiles from a Next client reference manifest.');
}

function deduplicateEntrypoints(
  entrypoints: Array<{ stylesheets: string[] }>,
): Array<{ stylesheets: string[] }> {
  const unique = new Map<string, { stylesheets: string[] }>();
  for (const entrypoint of entrypoints) {
    unique.set(stableJson(entrypoint), entrypoint);
  }
  return [...unique.values()].sort((left, right) => compareCodeUnits(stableJson(left), stableJson(right)));
}
