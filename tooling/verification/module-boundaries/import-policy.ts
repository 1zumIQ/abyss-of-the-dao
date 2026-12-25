/**
 * Shared per-import boundary policy used by both enforcement paths:
 * - the ESLint plugin (per file, in the editor and on lint),
 * - the CLI graph evaluator (tsc project graph, in check).
 *
 * Both paths must agree on every verdict so a violation reported by one is
 * never missed by the other.
 */

import type { ForbiddenImport, ModuleBoundaryConfig, ModuleRuntimeKind } from './config.ts';

/** One registered area with its normalized root and public entry files. */
export type SourceArea = {
  id: string;
  sourceRoot: string;
  runtimeKind: ModuleRuntimeKind;
  publicEntries?: readonly {
    entryFile: string;
    importPath: string;
  }[];
};

/** The part of the registry the per-import rules read. */
export type ImportPolicyConfig = Pick<
  ModuleBoundaryConfig,
  | 'strictSourceRoots'
  | 'publicEntries'
  | 'privateAreas'
  | 'testSupportEntries'
  | 'allowedEntryEdges'
  | 'allowedEntryFamilies'
  | 'forbiddenImports'
>;

export type ImportPolicyContext = {
  sourcePath: string;
  targetPath: string;
  specifier: string;
  sourceIsTest: boolean;
  sourceIsE2e: boolean;
};

export type ImportPolicyRuleId =
  | 'disallowed-entry-edge'
  | 'forbidden-import'
  | 'deep-import'
  | 'private-area-import'
  | 'owned-source-imports-unowned'
  | 'unregistered-strict-source'
  | 'app-import'
  | 'test-support'
  | 'unowned-source';

export type ImportPolicyVerdict =
  | { allowed: true }
  | { allowed: false; rule: ImportPolicyRuleId; detail: string };

export type ImportPolicy = {
  areas: readonly SourceArea[];
  areaOf: (file: string) => SourceArea | undefined;
  strictSourceRoots: readonly string[];
  allowedEdges: ReadonlySet<string>;
  allowedEntryFamilies: readonly {
    sourceIds: ReadonlySet<string>;
    targetIds: ReadonlySet<string>;
  }[];
  testSupportEntries: ReadonlyMap<string, { entryFile: string }>;
  forbiddenImports: readonly ForbiddenImport[];
};

/** A public entry's own file and its additional ones. */
export function publicEntriesOf(entry: ModuleBoundaryConfig['publicEntries'][number]) {
  return [{
    entryFile: entry.entryFile,
    importPath: entry.importPath,
  }, ...(entry.additionalEntries ?? [])];
}

/** Areas ordered most specific first, so findArea returns a file's owner. */
export function createSourceAreas(config: Pick<ModuleBoundaryConfig, 'publicEntries' | 'privateAreas'>): SourceArea[] {
  return [
    ...config.publicEntries.map((entry) => ({
      id: entry.id,
      sourceRoot: normalizeProjectPath(entry.sourceRoot),
      runtimeKind: entry.runtimeKind,
      publicEntries: publicEntriesOf(entry).map((publicEntry) => ({
        entryFile: normalizeProjectPath(publicEntry.entryFile),
        importPath: publicEntry.importPath,
      })),
    })),
    ...config.privateAreas.map((area) => ({
      id: area.id,
      sourceRoot: normalizeProjectPath(area.sourceRoot),
      runtimeKind: area.runtimeKind,
    })),
  ].sort((left, right) => right.sourceRoot.length - left.sourceRoot.length);
}

export function buildImportPolicy(config: ImportPolicyConfig): ImportPolicy {
  const areas = createSourceAreas(config);
  return {
    areas,
    areaOf: createAreaLookup(areas),
    strictSourceRoots: config.strictSourceRoots.map(normalizeProjectPath),
    allowedEdges: new Set(
      config.allowedEntryEdges.map(({ from, to }) => `${from}\0${to}`),
    ),
    allowedEntryFamilies: config.allowedEntryFamilies.map((family) => ({
      sourceIds: new Set(family.sourceIds),
      targetIds: new Set(family.targetIds),
    })),
    testSupportEntries: new Map(
      config.testSupportEntries.map((entry) => [entry.importPath, {
        entryFile: normalizeProjectPath(entry.entryFile),
      }]),
    ),
    forbiddenImports: (config.forbiddenImports ?? []).map((forbidden) => ({
      ...forbidden,
      sourceRoot: normalizeProjectPath(forbidden.sourceRoot),
    })),
  };
}

/**
 * A forbidden import is denied before resolution, so it holds for packages
 * that do not exist yet and cannot be granted by any registration.
 */
export function checkForbiddenImport(
  policy: ImportPolicy,
  sourcePath: string,
  specifier: string,
): ImportPolicyVerdict {
  const forbidden = policy.forbiddenImports.find(({ sourceRoot, packageName }) => (
    (sourcePath === sourceRoot || sourcePath.startsWith(`${sourceRoot}/`))
    && importsPackage(specifier, packageName)
  ));
  return forbidden
    ? denied('forbidden-import', `${forbidden.packageName} must never be imported here (forbidden by ${forbidden.declaredBy}).`)
    : { allowed: true };
}

/** Whether a bare specifier names the package itself or one of its subpaths. */
export function importsPackage(specifier: string, packageName: string): boolean {
  return specifier === packageName || specifier.startsWith(`${packageName}/`);
}

export function checkImportPolicy(
  policy: ImportPolicy,
  context: ImportPolicyContext,
): ImportPolicyVerdict {
  const { sourcePath, targetPath, specifier, sourceIsTest, sourceIsE2e } = context;
  const sourceAppRoot = appSourceRoot(sourcePath);
  const targetAppRoot = appSourceRoot(targetPath);
  const sourceArea = policy.areaOf(sourcePath);
  const targetArea = policy.areaOf(targetPath);
  const testSupportEntry = policy.testSupportEntries.get(specifier);

  if (testSupportEntry) {
    if (targetPath !== testSupportEntry.entryFile) {
      return denied('test-support', `Test support import ${specifier} must resolve to ${testSupportEntry.entryFile}.`);
    }
    const packageOwner = testSupportEntry.entryFile.match(/^(packages\/[^/]+)\//u)?.[1];
    const owningBrowserTest = packageOwner !== undefined
      && sourcePath.startsWith(`${packageOwner}/e2e/`);
    return sourceIsTest && (!sourceIsE2e || owningBrowserTest)
      ? { allowed: true }
      : denied('test-support', `Only unit tests or owning package browser tests may import test support ${specifier}.`);
  }

  if (targetAppRoot) {
    const appWorkspace = targetAppRoot.match(/^(apps\/[^/]+)\/src$/u)?.[1];
    const owningTest = sourceIsTest && !sourceIsE2e && appWorkspace !== undefined
      && sourcePath.startsWith(`${appWorkspace}/`);
    // Deployment/configuration entrypoints and build tooling belong to the
    // same App workspace, even when they live outside its src directory.
    const owningWorkspace = !sourceIsE2e && appWorkspace !== undefined
      && sourcePath.startsWith(`${appWorkspace}/`);
    // Proxy is a framework entrypoint, not an operation for production callers.
    if (/\/src\/proxy\.[cm]?[jt]s$/u.test(targetPath)) {
      return owningTest
        ? { allowed: true }
        : denied('app-import', 'Only owning App tests may import its Proxy entrypoint.');
    }
    if (sourceAppRoot === targetAppRoot || owningWorkspace) return { allowed: true };
    return denied('app-import', `Only source, tests and configuration owned by ${targetAppRoot} may import its implementation files.`);
  }

  if (
    !sourceArea
    && !targetArea
    && isSameNonStrictPackageSource(sourcePath, targetPath, policy.strictSourceRoots)
  ) {
    return { allowed: true };
  }

  if (sourceIsTest) {
    // Package-owned browser fixtures and test harnesses exercise their owner's
    // implementation without turning private components into public exports.
    const packageTestOwner = sourcePath.match(/^(packages\/[^/]+)\/(?:e2e|testing)\//u)?.[1];
    if (packageTestOwner && targetPath.startsWith(`${packageTestOwner}/src/`)) {
      return { allowed: true };
    }
    const sourceScope = logicalModuleScope(sourcePath);
    const targetScope = logicalModuleScope(targetPath);
    if (!sourceIsE2e && sourceArea && sourceArea.id === targetArea?.id) return { allowed: true };
    // An area's tests may exercise the private implementation areas it contains.
    if (
      !sourceIsE2e
      && sourceArea
      && targetArea
      && !targetArea.publicEntries
      && targetArea.sourceRoot.startsWith(`${sourceArea.sourceRoot}/`)
    ) return { allowed: true };
    if (!sourceIsE2e && sourceScope && sourceScope === targetScope) return { allowed: true };
    return validateExternalConsumer(targetPath, specifier, targetArea);
  }

  if (sourceAppRoot) return validateExternalConsumer(targetPath, specifier, targetArea);
  if (!sourceArea) return validateExternalConsumer(targetPath, specifier, targetArea);

  if (!targetArea) {
    if (isUnderAnyRoot(targetPath, policy.strictSourceRoots)) {
      return denied('unregistered-strict-source', 'Import reaches a source under a strict architecture root without a registered owner.');
    }
    return denied('owned-source-imports-unowned', 'Registered architecture source imports an unowned implementation path.');
  }
  if (sourceArea.id === targetArea.id) return { allowed: true };

  if (!isEntryRelationAllowed(policy, sourceArea.id, targetArea.id)) {
    return denied('disallowed-entry-edge', `Dependency ${sourceArea.id} -> ${targetArea.id} is not registered.`);
  }
  if (!targetArea.publicEntries) return { allowed: true };
  return validateExactPublicEntry(targetPath, specifier, targetArea);
}

function isEntryRelationAllowed(
  policy: ImportPolicy,
  sourceId: string,
  targetId: string,
): boolean {
  return sourceId === targetId
    || policy.allowedEdges.has(`${sourceId}\0${targetId}`)
    || policy.allowedEntryFamilies.some((family) => (
      family.sourceIds.has(sourceId) && family.targetIds.has(targetId)
    ));
}

function validateExternalConsumer(
  targetPath: string,
  specifier: string,
  targetArea: SourceArea | undefined,
): ImportPolicyVerdict {
  if (!targetArea) {
    return denied('unowned-source', `External consumer imports unowned source path ${targetPath}.`);
  }
  if (!targetArea.publicEntries) {
    return denied('private-area-import', `External consumer imports private area ${targetArea.id}.`);
  }
  return validateExactPublicEntry(targetPath, specifier, targetArea);
}

function validateExactPublicEntry(
  targetPath: string,
  specifier: string,
  targetArea: SourceArea,
): ImportPolicyVerdict {
  const publicEntries = targetArea.publicEntries;
  if (!publicEntries) return { allowed: true };
  // A bundler query such as `?inline` only says how the entry is loaded.
  const [importPath] = specifier.split('?', 1);
  if (publicEntries.some((entry) => (
    importPath === entry.importPath && targetPath === entry.entryFile
  ))) {
    return { allowed: true };
  }
  if (publicEntries.length === 1) {
    return denied('deep-import', `Use the exact public entry ${publicEntries[0].importPath}.`);
  }
  return denied('deep-import', `Use an exact public entry: ${publicEntries
    .map(({ importPath }) => importPath)
    .join(', ')}.`);
}

function denied(rule: ImportPolicyRuleId, detail: string): ImportPolicyVerdict {
  return { allowed: false, rule, detail };
}

export function createAreaLookup<T extends Pick<SourceArea, 'sourceRoot'>>(areas: readonly T[]) {
  const roots = new Map<string, number>();
  areas.forEach(({ sourceRoot }, index) => {
    if (!roots.has(sourceRoot)) roots.set(sourceRoot, index);
  });
  const cache = new Map<string, T | undefined>();
  return (file: string): T | undefined => {
    if (cache.has(file)) return cache.get(file);
    let first = roots.get(file);
    for (let slash = file.indexOf('/'); slash >= 0; slash = file.indexOf('/', slash + 1)) {
      const index = roots.get(file.slice(0, slash));
      if (index !== undefined && (first === undefined || index < first)) first = index;
    }
    const area = first === undefined ? undefined : areas[first];
    cache.set(file, area);
    return area;
  };
}

/** Whether `file` is `root` itself or lies below it. */
export function isUnderRoot(file: string, root: string): boolean {
  return file === root || file.startsWith(`${root}/`);
}

export function findArea<T extends Pick<SourceArea, 'sourceRoot'>>(file: string, areas: readonly T[]): T | undefined {
  return areas.find((area) => isUnderRoot(file, area.sourceRoot));
}

function isSameNonStrictPackageSource(
  source: string,
  target: string,
  strictSourceRoots: readonly string[],
): boolean {
  const sourceRoot = packageSourceRoot(source);
  const targetRoot = packageSourceRoot(target);
  return sourceRoot !== null
    && sourceRoot === targetRoot
    && !isUnderAnyRoot(source, strictSourceRoots)
    && !isUnderAnyRoot(target, strictSourceRoots);
}

function packageSourceRoot(file: string): string | null {
  const match = normalizeProjectPath(file).match(/^(packages\/[^/]+\/src)(?:\/|$)/u);
  return match?.[1] ?? null;
}

function isUnderAnyRoot(file: string, roots: readonly string[]): boolean {
  return roots.some((root) => isUnderRoot(file, root));
}

function logicalModuleScope(file: string): string | null {
  const source = sourcePathParts(file);
  if (!source) return null;
  const { root, parts } = source;
  if ((parts[0] === 'platform' || parts[0] === 'shared') && parts[1]) {
    return [...root, ...parts.slice(0, 2)].join('/');
  }

  const directoryParts = parts.slice(0, -1);
  if (directoryParts.at(-1) === '__tests__') directoryParts.pop();
  return directoryParts.length > 0 ? [...root, ...directoryParts].join('/') : null;
}

function sourcePathParts(file: string): { root: string[]; parts: string[] } | null {
  const parts = normalizeProjectPath(file).split('/');
  if (parts[0] === 'src') return { root: ['src'], parts: parts.slice(1) };
  if ((parts[0] === 'apps' || parts[0] === 'packages') && parts[1] && parts[2] === 'src') {
    return { root: parts.slice(0, 3), parts: parts.slice(3) };
  }
  return null;
}

export function appSourceRoot(file: string): string | null {
  const normalized = normalizeProjectPath(file);
  if (normalized === 'src/app' || normalized.startsWith('src/app/')) return 'src/app';
  const match = normalized.match(/^(apps\/[^/]+\/src)(?:\/|$)/u);
  return match?.[1] ?? null;
}

export function isTestPath(file: string): boolean {
  return isE2ePath(file)
    || file.startsWith('tests/')
    || file.startsWith('tooling/verification/tests/')
    || file.includes('/__tests__/')
    // The production import graph skips fixtures like tests, so they follow test rules.
    || file.includes('/__fixtures__/')
    // App test harnesses, unit-test fixtures and browser fixtures that render
    // production views with them.
    || /^apps\/[^/]+\/tooling\/testing\//u.test(file)
    || /^packages\/[^/]+\/testing\//u.test(file)
    || /\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(file);
}

export function isE2ePath(file: string): boolean {
  return file.startsWith('e2e/') || /^(?:apps|packages)\/[^/]+\/e2e\//u.test(file);
}

export function normalizeProjectPath(file: string): string {
  return file.replaceAll('\\', '/').replace(/^\.\//u, '').replace(/\/$/u, '');
}
