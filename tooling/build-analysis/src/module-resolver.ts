import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { exports as resolveExports, imports as resolveImports } from 'resolve.exports';

export type ProjectModuleResolver = {
  compilerOptions: ts.CompilerOptions;
  resolveLocalModule(containingFile: string, specifier: string): string | null;
};

export const scriptExtensions = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
] as const;
const fallbackExtensions = [...scriptExtensions, '.json', '.vue'] as const;

/**
 * `workspaceDirs` limits workspace-package fallback resolution to those
 * project-relative workspaces, so a scoped lint reads no package.json outside
 * its dependency closure. By default every workspace is visible.
 */
export function createProjectModuleResolver(
  projectRoot: string,
  tsconfigPath = 'tsconfig.json',
  workspaceDirs?: readonly string[] | null,
): ProjectModuleResolver {
  const absoluteRoot = path.resolve(projectRoot);
  const packageImportsCache = new Map<string, PackageImports>();
  const workspacePackages = readWorkspacePackages(absoluteRoot, workspaceDirs ?? null);
  const absoluteConfigPath = path.resolve(absoluteRoot, tsconfigPath);
  const configFile = ts.readConfigFile(absoluteConfigPath, ts.sys.readFile);
  if (configFile.error) {
    throw new Error(formatTypeScriptDiagnostic(configFile.error));
  }

  const parsed = ts.parseJsonConfigFileContent(
    configFile.config,
    ts.sys,
    path.dirname(absoluteConfigPath),
    undefined,
    absoluteConfigPath,
  );
  if (parsed.errors.length > 0) {
    throw new Error(parsed.errors.map(formatTypeScriptDiagnostic).join('\n'));
  }

  const compilerOptions = parsed.options;
  const resolutionCache = ts.createModuleResolutionCache(
    absoluteRoot,
    (fileName) => fileName,
    compilerOptions,
  );

  const paths = createResolverPaths(absoluteRoot);
  const resolvedModules = new Map<string, string | null>();

  function resolveWithTypeScript(containingFile: string, specifier: string) {
    const file = ts.resolveModuleName(specifier, containingFile, compilerOptions, ts.sys, resolutionCache)
      .resolvedModule?.resolvedFileName;
    return file ? paths.normalizeLocalPath(file) : null;
  }

  function resolve(containingFile: string, specifier: string): string | null {
    const bare = parsePackageSpecifier(specifier);
    if (bare && !specifier.startsWith('@/') && !workspacePackages.has(bare.packageName)) {
      // TypeScript can still resolve a bare name via paths, baseUrl or a local
      // symlink. No workspace export or file-candidate fallback applies to it.
      return resolveWithTypeScript(containingFile, specifier);
    }
    if (specifier.startsWith('@/')) {
      const aliasRoot = workspaceAliasRoot(absoluteRoot, containingFile);
      if (aliasRoot) {
        const resolvedAlias = paths.resolveFileCandidate(path.join(aliasRoot, specifier.slice(2)));
        if (resolvedAlias) return paths.normalizeLocalPath(resolvedAlias);
      }
    }
    if (specifier.startsWith('#')) {
      const packageRoot = paths.nearestPackageRoot(path.dirname(containingFile));
      const packageImports = packageImportsCache.get(packageRoot)
        ?? readPackageImports(packageRoot);
      packageImportsCache.set(packageRoot, packageImports);
      const packageImport = resolvePackageImport(paths, packageRoot, packageImports, specifier);
      if (packageImport !== undefined) return packageImport;
    }
    // Resolve the actual SFC before TypeScript can substitute a declaration shim.
    if (specifier.endsWith('.vue')) {
      const component = fallbackResolve(paths, absoluteRoot, containingFile, specifier)
        ?? resolveWorkspacePackage(paths, workspacePackages, specifier);
      if (component) return component;
    }
    const localResolved = resolveWithTypeScript(containingFile, specifier);
    // A workspace export of generated JavaScript resolves to its runtime file,
    // not the declaration TypeScript reads beside it.
    if (localResolved?.endsWith('.d.ts')) {
      const runtime = resolveWorkspacePackage(paths, workspacePackages, specifier);
      if (runtime && !runtime.endsWith('.d.ts')) return runtime;
    }
    if (localResolved) {
      if (localResolved.endsWith('.d.vue.ts') || localResolved.endsWith('.vue.d.ts')) {
        const component = resolveWorkspacePackage(paths, workspacePackages, specifier);
        if (component?.endsWith('.vue')) return component;
      }
      return localResolved;
    }

    const workspaceResolved = resolveWorkspacePackage(
      paths,
      workspacePackages,
      specifier,
    );
    if (workspaceResolved) return workspaceResolved;

    return fallbackResolve(paths, absoluteRoot, containingFile, specifier);
  }

  return {
    compilerOptions,
    resolveLocalModule(containingFile, rawSpecifier) {
      const specifier = stripResourceQuery(rawSpecifier);
      const key = path.dirname(containingFile) + '\0' + specifier;
      if (!resolvedModules.has(key)) resolvedModules.set(key, resolve(containingFile, specifier));
      return resolvedModules.get(key) ?? null;
    },
  };
}

type PackageImportTarget = string | readonly PackageImportTarget[] | {
  readonly [condition: string]: PackageImportTarget | null;
} | null;

export type PackageImports = Readonly<Record<string, PackageImportTarget>>;

type WorkspacePackage = {
  root: string;
  exports: PackageImports;
};

type WorkspacePackages = ReadonlyMap<string, WorkspacePackage>;

function readWorkspacePackages(
  projectRoot: string,
  workspaceDirs: readonly string[] | null,
): WorkspacePackages {
  const packages = new Map<string, WorkspacePackage>();
  const packageRoots = workspaceDirs
    ? workspaceDirs.map((dir) => path.join(projectRoot, dir))
    : ['apps', 'packages', 'tooling'].flatMap((workspaceRoot) => {
      const absoluteWorkspaceRoot = path.join(projectRoot, workspaceRoot);
      if (!fs.existsSync(absoluteWorkspaceRoot)) return [];
      return fs.readdirSync(absoluteWorkspaceRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.join(absoluteWorkspaceRoot, entry.name));
    });
  for (const packageRoot of packageRoots) {
    const packageJson = readPackageJson(packageRoot);
    if (!packageJson?.name) continue;
    packages.set(packageJson.name, {
      root: packageRoot,
      exports: packageJson.exports,
    });
  }
  return packages;
}

function readPackageJson(projectRoot: string): { name?: string; exports: PackageImports } | null {
  const packagePath = path.join(projectRoot, 'package.json');
  if (!fs.existsSync(packagePath)) return null;
  const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8')) as {
    name?: unknown;
    exports?: unknown;
  };
  return {
    name: typeof packageJson.name === 'string' ? packageJson.name : undefined,
    exports: packageJson.exports && typeof packageJson.exports === 'object'
      && !Array.isArray(packageJson.exports)
      ? packageJson.exports as PackageImports
      : {},
  };
}

function readPackageImports(projectRoot: string): PackageImports {
  const packagePath = path.join(projectRoot, 'package.json');
  if (!fs.existsSync(packagePath)) return {};
  const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8')) as { imports?: unknown };
  if (!packageJson.imports || typeof packageJson.imports !== 'object' || Array.isArray(packageJson.imports)) {
    return {};
  }
  return packageJson.imports as PackageImports;
}

function resolveWorkspacePackage(
  paths: ResolverPaths,
  workspacePackages: WorkspacePackages,
  specifier: string,
): string | null {
  const parsed = parsePackageSpecifier(specifier);
  if (!parsed) return null;
  const workspacePackage = workspacePackages.get(parsed.packageName);
  if (!workspacePackage) return null;

  const exportKey = parsed.subpath ? `./${parsed.subpath}` : '.';
  const exportedTargets = resolvePackageTargets(workspacePackage.exports, exportKey);
  for (const target of exportedTargets) {
    if (!target.startsWith('./')) continue;
    const exportedFile = paths.resolveFileCandidate(path.resolve(
      workspacePackage.root,
      target,
    ));
    if (exportedFile) return paths.normalizeLocalPath(exportedFile);
  }

  if (!parsed.subpath) return null;
  const deepImportCandidates = [
    path.join(workspacePackage.root, parsed.subpath),
    path.join(workspacePackage.root, 'src', parsed.subpath),
  ];
  for (const candidate of deepImportCandidates) {
    const resolved = paths.resolveFileCandidate(candidate);
    if (resolved) return paths.normalizeLocalPath(resolved);
  }
  return null;
}

function parsePackageSpecifier(
  specifier: string,
): { packageName: string; subpath: string } | null {
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('#')) {
    return null;
  }
  const parts = specifier.split('/');
  const packagePartCount = specifier.startsWith('@') ? 2 : 1;
  if (parts.length < packagePartCount) return null;
  return {
    packageName: parts.slice(0, packagePartCount).join('/'),
    subpath: parts.slice(packagePartCount).join('/'),
  };
}

function resolvePackageImport(
  paths: ResolverPaths,
  projectRoot: string,
  imports: PackageImports,
  specifier: string,
): string | null | undefined {
  const targets = resolvePackageImportsTargets(imports, specifier);
  if (targets.length === 0) return undefined;
  for (const target of targets) {
    if (!target.startsWith('./')) continue;
    const absoluteTarget = path.resolve(projectRoot, target);
    if (paths.fileKind(absoluteTarget) !== 'file') return null;
    return paths.normalizeLocalPath(absoluteTarget, projectRoot);
  }
  return null;
}

const providerConditions = { conditions: ['cloudflare', 'workerd'] } as const;

/**
 * Follow the Cloudflare build conditions, including native workerd providers,
 * so boundary checks inspect the deployed implementation.
 */
function resolvePackageTargets(
  entries: PackageImports,
  specifier: string,
): readonly string[] {
  if (Object.keys(entries).length === 0) return [];
  try {
    const output = resolveExports({ exports: entries }, specifier, providerConditions);
    return output ?? [];
  } catch {
    // The resolver throws for a specifier the map does not declare under these conditions.
    return [];
  }
}

/**
 * The targets of a package `imports` specifier under the same conditions, so
 * boundary registries derived from an `imports` map name the files this graph
 * reaches. A pattern key resolves to its own target pattern.
 */
export function resolvePackageImportsTargets(
  entries: PackageImports,
  specifier: string,
): readonly string[] {
  if (Object.keys(entries).length === 0) return [];
  try {
    const output = resolveImports({ imports: entries }, specifier, providerConditions);
    return output ?? [];
  } catch {
    // As for exports: the map does not declare the specifier under these conditions.
    return [];
  }
}

function fallbackResolve(
  paths: ResolverPaths,
  projectRoot: string,
  containingFile: string,
  specifier: string,
): string | null {
  let unresolvedBase: string | null = null;
  if (specifier.startsWith('@/')) {
    const aliasRoot = workspaceAliasRoot(projectRoot, containingFile);
    unresolvedBase = aliasRoot ? path.join(aliasRoot, specifier.slice(2)) : null;
  } else if (specifier.startsWith('.')) {
    unresolvedBase = path.resolve(path.dirname(containingFile), specifier);
  }

  if (!unresolvedBase) return null;
  const match = paths.resolveFileCandidate(unresolvedBase);
  return match ? paths.normalizeLocalPath(match) : null;
}

function workspaceAliasRoot(projectRoot: string, containingFile: string): string | null {
  const relative = path.relative(projectRoot, containingFile).split(path.sep);
  if (relative[0] !== 'apps' || !relative[1]) return null;
  return path.join(projectRoot, 'apps', relative[1], 'src');
}

type ResolverPaths = ReturnType<typeof createResolverPaths>;

function createResolverPaths(absoluteRoot: string) {
  const realpaths = new Map<string, string>();
  const kinds = new Map<string, 'file' | 'dir' | 'none'>();
  const packageRoots = new Map<string, string>();

  function fileKind(file: string) {
    let kind = kinds.get(file);
    if (!kind) {
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      kind = stat?.isFile() ? 'file' : stat?.isDirectory() ? 'dir' : 'none';
      kinds.set(file, kind);
    }
    return kind;
  }

  function normalizeRealpath(file: string) {
    let real = realpaths.get(file);
    if (!real) {
      real = fs.existsSync(file) ? fs.realpathSync.native(file) : file;
      realpaths.set(file, real);
    }
    return real;
  }

  const canonicalRoot = normalizeRealpath(absoluteRoot);
  function normalizeLocalPath(file: string, root = absoluteRoot): string | null {
    const relative = path.relative(
      root === absoluteRoot ? canonicalRoot : normalizeRealpath(root),
      normalizeRealpath(path.resolve(file)),
    );
    if (relative.startsWith('..') || path.isAbsolute(relative) || relative.includes('node_modules')) {
      return null;
    }
    return path.resolve(root, relative);
  }

  function nearestPackageRoot(dir: string): string {
    const cached = packageRoots.get(dir);
    if (cached) return cached;
    let root = dir;
    if (dir !== absoluteRoot && fileKind(path.join(dir, 'package.json')) === 'none') {
      const parent = path.dirname(dir);
      root = parent !== dir && normalizeLocalPath(parent) ? nearestPackageRoot(parent) : absoluteRoot;
    }
    packageRoots.set(dir, root);
    return root;
  }

  function resolveFileCandidate(base: string): string | null {
    if (fileKind(base) === 'file') return base;
    for (const extension of fallbackExtensions) {
      if (fileKind(base + extension) === 'file') return base + extension;
    }
    if (fileKind(base) === 'dir') {
      for (const extension of fallbackExtensions) {
        const index = path.join(base, 'index' + extension);
        if (fileKind(index) === 'file') return index;
      }
    }
    return null;
  }

  return { fileKind, normalizeLocalPath, nearestPackageRoot, resolveFileCandidate };
}

function stripResourceQuery(specifier: string): string {
  const queryIndex = specifier.indexOf('?');
  const fragmentIndex = specifier.indexOf('#', specifier.startsWith('#') ? 1 : 0);
  const resourceSuffixIndexes = [queryIndex, fragmentIndex].filter((index) => index !== -1);
  const suffixIndex = resourceSuffixIndexes.length > 0
    ? Math.min(...resourceSuffixIndexes)
    : -1;
  return suffixIndex === -1 ? specifier : specifier.slice(0, suffixIndex);
}

function formatTypeScriptDiagnostic(diagnostic: ts.Diagnostic): string {
  return ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
}
