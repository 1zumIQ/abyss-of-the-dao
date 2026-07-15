import fs from 'node:fs';
import path from 'node:path';
import postcss, { type AtRule, type ChildNode, type Container } from 'postcss';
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

export function extractCssContractBaseline(projectRoot: string, buildDir: string): JsonValue {
  const resolvedBuildDir = assertProjectLocalBuildDir(projectRoot, buildDir);
  assertFreshNextBuild(projectRoot, [
    path.join(resolvedBuildDir, 'BUILD_ID'),
    path.join(resolvedBuildDir, 'app-path-routes-manifest.json'),
    path.join(resolvedBuildDir, 'routes-manifest.json'),
    path.join(resolvedBuildDir, 'prerender-manifest.json'),
  ]);
  const sourcePath = discoverGlobalCssEntry(projectRoot);
  const compiled = extractCompiledCssContract(resolvedBuildDir);

  return toJsonValue({
    schemaVersion: 1,
    source: {
      orderedImports: discoverOrderedCssImports(sourcePath),
    },
    compiled,
  });
}

/**
 * Keeps semantic package imports ordered while recursively flattening relative
 * aggregation imports, whose physical paths are intentionally migration-safe.
 */
export function discoverOrderedCssImports(entryPath: string): string[] {
  const inspect = (pathname: string, stack: ReadonlySet<string>): string[] => {
    const resolvedPath = path.resolve(pathname);
    if (stack.has(resolvedPath)) throw new Error(`Circular CSS import detected at ${resolvedPath}.`);
    const nextStack = new Set([...stack, resolvedPath]);
    const root = postcss.parse(fs.readFileSync(resolvedPath, 'utf8'), { from: resolvedPath });
    const imports: string[] = [];
    for (const node of root.nodes) {
      if (node.type !== 'atrule' || node.name.toLowerCase() !== 'import') continue;
      const target = cssImportTarget(node.params);
      if (target?.startsWith('.')) {
        const importedPath = path.resolve(path.dirname(resolvedPath), target);
        if (!fs.existsSync(importedPath)) {
          throw new Error(`Relative CSS import does not exist: ${target}.`);
        }
        imports.push(...inspect(importedPath, nextStack));
      } else {
        imports.push(normalizeCssText(node.params));
      }
    }
    return imports;
  };
  return inspect(entryPath, new Set());
}

function cssImportTarget(params: string): string | undefined {
  const quoted = /^(['"])(.*?)\1/u.exec(params.trim());
  if (quoted) return quoted[2];
  const url = /^url\(\s*(['"]?)(.*?)\1\s*\)/u.exec(params.trim());
  return url?.[2];
}

export function discoverGlobalCssEntry(projectRoot: string): string {
  const layoutPath = path.join(projectRoot, 'src', 'app', 'layout.tsx');
  const source = fs.readFileSync(layoutPath, 'utf8');
  const sourceFile = ts.createSourceFile(layoutPath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const specifier = statement.moduleSpecifier.text;
    if (!specifier.endsWith('.css') || !specifier.startsWith('.')) continue;
    const resolved = path.resolve(path.dirname(layoutPath), specifier);
    if (fs.existsSync(resolved)) return resolved;
  }
  throw new Error('Unable to discover the global CSS import from src/app/layout.tsx.');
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
  const ast = toJsonValue(root.nodes
    .filter((node) => node.type !== 'comment')
    .map(normalizeCssNode));
  const counts = countCssNodes(root);
  return {
    orderedImports,
    ast,
    counts,
    semanticSha256: sha256(stableJson(ast)),
  };
}

function normalizeCssNode(node: ChildNode): JsonValue {
  switch (node.type) {
    case 'decl':
      return toJsonValue({
        type: 'declaration',
        property: node.prop,
        value: normalizeCssText(node.value),
        important: node.important,
      });
    case 'rule':
      return toJsonValue({
        type: 'rule',
        selector: normalizeCssText(node.selector),
        nodes: node.nodes.filter((child) => child.type !== 'comment').map(normalizeCssNode),
      });
    case 'atrule':
      return toJsonValue({
        type: 'at-rule',
        name: node.name.toLowerCase(),
        params: normalizeCssText(node.params),
        nodes: node.nodes?.filter((child) => child.type !== 'comment').map(normalizeCssNode) ?? [],
      });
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

function countCssNodes(root: Container): CssCounts {
  const counts: CssCounts = { rules: 0, declarations: 0, media: 0, layers: 0, keyframes: 0 };
  root.walk((node) => {
    if (node.type === 'rule') counts.rules += 1;
    if (node.type === 'decl') counts.declarations += 1;
    if (node.type === 'atrule') {
      const name = node.name.toLowerCase();
      if (name === 'media') counts.media += 1;
      if (name === 'layer') counts.layers += 1;
      if (name === 'keyframes' || name.endsWith('keyframes')) counts.keyframes += 1;
    }
  });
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
      if (!entry.includes('[project]/src/')) continue;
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
