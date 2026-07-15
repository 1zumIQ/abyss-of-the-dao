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
  const queryIndex = specifier.search(/[?#]/u);
  return queryIndex === -1 ? specifier : specifier.slice(0, queryIndex);
}

function formatTypeScriptDiagnostic(diagnostic: ts.Diagnostic): string {
  return ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
}
