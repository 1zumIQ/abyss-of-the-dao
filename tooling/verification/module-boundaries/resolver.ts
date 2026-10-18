import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export type ProjectModuleResolver = {
  compilerOptions: ts.CompilerOptions;
  resolveLocalModule(containingFile: string, specifier: string): string | null;
};

const fallbackExtensions = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
] as const;

export function createProjectModuleResolver(
  projectRoot: string,
  tsconfigPath = 'tsconfig.json',
): ProjectModuleResolver {
  const absoluteRoot = path.resolve(projectRoot);
  const packageImportsCache = new Map<string, PackageImports>();
  const workspacePackages = readWorkspacePackages(absoluteRoot);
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

  return {
    compilerOptions,
    resolveLocalModule(containingFile, rawSpecifier) {
      const specifier = stripResourceQuery(rawSpecifier);
      if (specifier.startsWith('@/')) {
        const aliasRoot = workspaceAliasRoot(absoluteRoot, containingFile);
        if (aliasRoot) {
          const resolvedAlias = resolveFileCandidate(path.join(aliasRoot, specifier.slice(2)));
          if (resolvedAlias) return normalizeLocalPath(absoluteRoot, resolvedAlias);
        }
      }
      if (specifier.startsWith('#')) {
        const packageRoot = nearestPackageRoot(absoluteRoot, containingFile);
        const packageImports = packageImportsCache.get(packageRoot)
          ?? readPackageImports(packageRoot);
        packageImportsCache.set(packageRoot, packageImports);
        const packageImport = resolvePackageImport(packageRoot, packageImports, specifier);
        if (packageImport !== undefined) return packageImport;
      }
      const resolved = ts.resolveModuleName(
        specifier,
        containingFile,
        compilerOptions,
        ts.sys,
        resolutionCache,
      ).resolvedModule?.resolvedFileName;

      const localResolved = resolved && normalizeLocalPath(absoluteRoot, resolved);
      if (localResolved) return localResolved;

      const workspaceResolved = resolveWorkspacePackage(
        absoluteRoot,
        workspacePackages,
        specifier,
      );
      if (workspaceResolved) return workspaceResolved;

      return fallbackResolve(absoluteRoot, containingFile, specifier);
    },
  };
}

type PackageImportTarget = string | readonly PackageImportTarget[] | {
  readonly [condition: string]: PackageImportTarget | null;
} | null;

type PackageImports = Readonly<Record<string, PackageImportTarget>>;

type WorkspacePackage = {
  root: string;
  exports: PackageImports;
};

type WorkspacePackages = ReadonlyMap<string, WorkspacePackage>;

function readWorkspacePackages(projectRoot: string): WorkspacePackages {
  const packages = new Map<string, WorkspacePackage>();
  for (const workspaceRoot of ['apps', 'packages', 'tooling']) {
    const absoluteWorkspaceRoot = path.join(projectRoot, workspaceRoot);
    if (!fs.existsSync(absoluteWorkspaceRoot)) continue;
    for (const entry of fs.readdirSync(absoluteWorkspaceRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const packageRoot = path.join(absoluteWorkspaceRoot, entry.name);
      const packageJson = readPackageJson(packageRoot);
      if (!packageJson?.name) continue;
      packages.set(packageJson.name, {
        root: packageRoot,
        exports: packageJson.exports,
      });
    }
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
  projectRoot: string,
  workspacePackages: WorkspacePackages,
  specifier: string,
): string | null {
  const parsed = parsePackageSpecifier(specifier);
  if (!parsed) return null;
  const workspacePackage = workspacePackages.get(parsed.packageName);
  if (!workspacePackage) return null;

  const exportKey = parsed.subpath ? `./${parsed.subpath}` : '.';
  const exportMatch = findPackageMapMatch(workspacePackage.exports, exportKey);
  if (exportMatch) {
    const target = selectRuntimeTarget(exportMatch.target);
    if (target?.startsWith('./')) {
      const substitutedTarget = exportMatch.patternValue === null
        ? target
        : target.replaceAll('*', exportMatch.patternValue);
      const exportedFile = resolveFileCandidate(path.resolve(
        workspacePackage.root,
        substitutedTarget,
      ));
      if (exportedFile) return normalizeLocalPath(projectRoot, exportedFile);
    }
  }

  if (!parsed.subpath) return null;
  const deepImportCandidates = [
    path.join(workspacePackage.root, parsed.subpath),
    path.join(workspacePackage.root, 'src', parsed.subpath),
  ];
  for (const candidate of deepImportCandidates) {
    const resolved = resolveFileCandidate(candidate);
    if (resolved) return normalizeLocalPath(projectRoot, resolved);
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
  projectRoot: string,
  imports: PackageImports,
  specifier: string,
): string | null | undefined {
  const match = findPackageImportMatch(imports, specifier);
  if (!match) return undefined;
  const target = selectRuntimeTarget(match.target);
  if (!target?.startsWith('./')) return null;
  const substitutedTarget = match.patternValue === null
    ? target
    : target.replaceAll('*', match.patternValue);
  const absoluteTarget = path.resolve(projectRoot, substitutedTarget);
  if (!fs.existsSync(absoluteTarget) || !fs.statSync(absoluteTarget).isFile()) return null;
  return normalizeLocalPath(projectRoot, absoluteTarget);
}

function findPackageImportMatch(
  imports: PackageImports,
  specifier: string,
): { target: PackageImportTarget; patternValue: string | null } | null {
  return findPackageMapMatch(imports, specifier);
}

function findPackageMapMatch(
  entries: PackageImports,
  specifier: string,
): { target: PackageImportTarget; patternValue: string | null } | null {
  const exact = entries[specifier];
  if (exact !== undefined) return { target: exact, patternValue: null };

  const patterns = Object.entries(entries)
    .map(([key, target]) => {
      const wildcardIndex = key.indexOf('*');
      if (wildcardIndex === -1 || wildcardIndex !== key.lastIndexOf('*')) return null;
      const prefix = key.slice(0, wildcardIndex);
      const suffix = key.slice(wildcardIndex + 1);
      if (!specifier.startsWith(prefix) || !specifier.endsWith(suffix)) return null;
      return {
        key,
        target,
        patternValue: specifier.slice(prefix.length, specifier.length - suffix.length),
      };
    })
    .filter((match): match is NonNullable<typeof match> => match !== null)
    .sort((left, right) => right.key.length - left.key.length);
  return patterns[0] ?? null;
}

function selectRuntimeTarget(target: PackageImportTarget): string | null {
  if (typeof target === 'string') return target;
  if (target === null) return null;
  if (isPackageImportTargetArray(target)) {
    for (const candidate of target) {
      const selected = selectRuntimeTarget(candidate);
      if (selected) return selected;
    }
    return null;
  }
  for (const [condition, candidate] of Object.entries(target)) {
    if (condition === 'types' || candidate === null) continue;
    const selected = selectRuntimeTarget(candidate);
    if (selected) return selected;
  }
  return null;
}

function isPackageImportTargetArray(
  target: PackageImportTarget,
): target is readonly PackageImportTarget[] {
  return Array.isArray(target);
}

function fallbackResolve(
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
  const match = resolveFileCandidate(unresolvedBase);
  return match ? normalizeLocalPath(projectRoot, match) : null;
}

function resolveFileCandidate(unresolvedBase: string): string | null {
  const candidates = [
    unresolvedBase,
    ...fallbackExtensions.map((extension) => `${unresolvedBase}${extension}`),
    ...fallbackExtensions.map((extension) => path.join(unresolvedBase, `index${extension}`)),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) ?? null;
}

function workspaceAliasRoot(projectRoot: string, containingFile: string): string | null {
  const relative = path.relative(projectRoot, containingFile).split(path.sep);
  if (relative[0] !== 'apps' || !relative[1]) return null;
  return path.join(projectRoot, 'apps', relative[1], 'src');
}

function nearestPackageRoot(projectRoot: string, containingFile: string): string {
  let current = path.dirname(containingFile);
  while (current !== projectRoot) {
    if (fs.existsSync(path.join(current, 'package.json'))) return current;
    const parent = path.dirname(current);
    if (parent === current || !normalizeLocalPath(projectRoot, parent)) break;
    current = parent;
  }
  return projectRoot;
}

function normalizeLocalPath(projectRoot: string, resolvedFile: string): string | null {
  const absoluteRoot = path.resolve(projectRoot);
  const realRoot = fs.existsSync(absoluteRoot)
    ? fs.realpathSync.native(absoluteRoot)
    : absoluteRoot;
  const absoluteFile = path.resolve(resolvedFile);
  const realFile = fs.existsSync(absoluteFile)
    ? fs.realpathSync.native(absoluteFile)
    : absoluteFile;
  const relative = path.relative(realRoot, realFile);
  if (relative.startsWith('..') || path.isAbsolute(relative) || relative.includes('node_modules')) {
    return null;
  }
  return path.resolve(absoluteRoot, relative);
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
