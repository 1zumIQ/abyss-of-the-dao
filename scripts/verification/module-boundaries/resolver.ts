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
  tsconfigPath = 'tsconfig.next.json',
): ProjectModuleResolver {
  const absoluteRoot = path.resolve(projectRoot);
  const packageImports = readPackageImports(absoluteRoot);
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
      if (specifier.startsWith('#')) {
        const packageImport = resolvePackageImport(absoluteRoot, packageImports, specifier);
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

      return fallbackResolve(absoluteRoot, containingFile, specifier);
    },
  };
}

type PackageImportTarget = string | readonly PackageImportTarget[] | {
  readonly [condition: string]: PackageImportTarget | null;
} | null;

type PackageImports = Readonly<Record<string, PackageImportTarget>>;

function readPackageImports(projectRoot: string): PackageImports {
  const packagePath = path.join(projectRoot, 'package.json');
  if (!fs.existsSync(packagePath)) return {};
  const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8')) as {
    imports?: unknown;
  };
  if (!packageJson.imports || typeof packageJson.imports !== 'object' || Array.isArray(packageJson.imports)) {
    return {};
  }
  return packageJson.imports as PackageImports;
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
  const exact = imports[specifier];
  if (exact !== undefined) return { target: exact, patternValue: null };

  const patterns = Object.entries(imports)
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
  if (Array.isArray(target)) {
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

function fallbackResolve(
  projectRoot: string,
  containingFile: string,
  specifier: string,
): string | null {
  let unresolvedBase: string | null = null;
  if (specifier.startsWith('@/')) {
    unresolvedBase = path.join(projectRoot, 'src', specifier.slice(2));
  } else if (specifier.startsWith('.')) {
    unresolvedBase = path.resolve(path.dirname(containingFile), specifier);
  }

  if (!unresolvedBase) return null;
  const candidates = [
    unresolvedBase,
    ...fallbackExtensions.map((extension) => `${unresolvedBase}${extension}`),
    ...fallbackExtensions.map((extension) => path.join(unresolvedBase, `index${extension}`)),
  ];
  const match = candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
  return match ? normalizeLocalPath(projectRoot, match) : null;
}

function normalizeLocalPath(projectRoot: string, resolvedFile: string): string | null {
  const normalized = path.resolve(resolvedFile);
  const relative = path.relative(projectRoot, normalized);
  if (relative.startsWith('..') || path.isAbsolute(relative) || relative.includes('node_modules')) {
    return null;
  }
  return path.resolve(projectRoot, normalized);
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
