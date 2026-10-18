import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { assertProjectLocalBuildDir } from './next-build';
import {
  compareCodeUnits,
  listFiles,
  readJsonFile,
  sha256,
  slashPath,
  stableJson,
  toJsonValue,
  type JsonValue,
} from './shared';

type RouteManifest = {
  version?: unknown;
  headers?: unknown[];
  rewrites?: { beforeFiles?: unknown[]; afterFiles?: unknown[]; fallback?: unknown[] };
};

type PrerenderEntry = {
  srcRoute?: unknown;
  initialRevalidateSeconds?: unknown;
  initialStatus?: unknown;
};

type PrerenderManifest = {
  version?: unknown;
  routes?: Record<string, PrerenderEntry>;
  dynamicRoutes?: Record<string, { fallback?: unknown }>;
  notFoundRoutes?: unknown[];
};

const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'] as const;
const ROUTE_CONFIG_EXPORTS = new Set([
  'dynamic',
  'dynamicParams',
  'maxDuration',
  'revalidate',
  'runtime',
]);

export function extractRoutesBaseline(projectRoot: string, buildDir: string): JsonValue {
  const resolvedBuildDir = assertProjectLocalBuildDir(projectRoot, buildDir);
  const manifestPaths = {
    appPaths: path.join(resolvedBuildDir, 'app-path-routes-manifest.json'),
    routes: path.join(resolvedBuildDir, 'routes-manifest.json'),
    prerender: path.join(resolvedBuildDir, 'prerender-manifest.json'),
    buildId: path.join(resolvedBuildDir, 'BUILD_ID'),
  };
  assertFreshNextBuild(projectRoot, Object.values(manifestPaths));

  const appPaths = readJsonFile(manifestPaths.appPaths) as Record<string, unknown>;
  const routeManifest = readJsonFile(manifestPaths.routes) as RouteManifest;
  const prerenderManifest = readJsonFile(manifestPaths.prerender) as PrerenderManifest;

  const routeMappings = Object.entries(appPaths)
    .filter(([appPath, routePath]) => (
      typeof routePath === 'string'
      && !appPath.startsWith('/_global-error')
      && !appPath.startsWith('/_not-found')
    ))
    .sort(([left], [right]) => compareCodeUnits(left, right))
    .map(([appPath, routePath]) => ({
      appPath,
      kind: appPath.endsWith('/route') ? 'route-handler' : 'page',
      routePath,
    }));

  const staticGroups = new Map<string, {
    paths: string[];
    revalidate: Set<string>;
    statuses: Set<number>;
  }>();
  for (const [outputPath, entry] of Object.entries(prerenderManifest.routes ?? {})) {
    const sourceRoute = typeof entry.srcRoute === 'string' ? entry.srcRoute : outputPath;
    if (sourceRoute.startsWith('/_global-error') || sourceRoute.startsWith('/_not-found')) continue;
    const group = staticGroups.get(sourceRoute) ?? {
      paths: [],
      revalidate: new Set<string>(),
      statuses: new Set<number>(),
    };
    group.paths.push(outputPath);
    group.revalidate.add(stableJson(entry.initialRevalidateSeconds ?? false).trim());
    group.statuses.add(typeof entry.initialStatus === 'number' ? entry.initialStatus : 200);
    staticGroups.set(sourceRoute, group);
  }

  const staticParams = [...staticGroups.entries()]
    .sort(([left], [right]) => compareCodeUnits(left, right))
    .map(([sourceRoute, group]) => {
      const paths = group.paths.sort(compareCodeUnits);
      return {
        sourceRoute,
        count: paths.length,
        pathsSha256: sha256(paths.join('\n')),
        revalidate: [...group.revalidate].sort(compareCodeUnits).map((value) => JSON.parse(value) as unknown),
        statuses: [...group.statuses].sort((left, right) => left - right),
      };
    });

  const dynamicRoutes = Object.entries(prerenderManifest.dynamicRoutes ?? {})
    .filter(([route]) => !route.startsWith('/_'))
    .sort(([left], [right]) => compareCodeUnits(left, right))
    .map(([route, entry]) => ({ route, fallback: entry.fallback ?? null }));

  const rewrites = routeManifest.rewrites ?? {};
  const projectRewrites = {
    beforeFiles: sanitizeRules(rewrites.beforeFiles ?? []).filter((rule) => !isInternalNextRewrite(rule)),
    afterFiles: sanitizeRules(rewrites.afterFiles ?? []).filter((rule) => !isInternalNextRewrite(rule)),
    fallback: sanitizeRules(rewrites.fallback ?? []).filter((rule) => !isInternalNextRewrite(rule)),
  };

  return toJsonValue({
    schemaVersion: 1,
    provenance: {
      source: 'fresh-next-build-manifests',
      routesManifestVersion: routeManifest.version ?? null,
      prerenderManifestVersion: prerenderManifest.version ?? null,
    },
    routeMappings,
    routeHandlers: extractRouteHandlers(projectRoot),
    projectHeaders: sanitizeRules(routeManifest.headers ?? []),
    projectRewrites,
    vercelRoutes: extractVercelRoutes(projectRoot),
    staticParams,
    dynamicRoutes,
    notFoundRoutes: (prerenderManifest.notFoundRoutes ?? [])
      .filter((value): value is string => typeof value === 'string')
      .sort(compareCodeUnits),
  });
}

export function assertFreshNextBuild(projectRoot: string, requiredPaths: string[]): void {
  const missing = requiredPaths.filter((pathname) => !fs.existsSync(pathname));
  if (missing.length > 0) {
    throw new Error(
      `A fresh Next build is required; missing ${missing.map((pathname) => path.basename(pathname)).join(', ')}. Run next build before validating architecture baselines.`,
    );
  }

  const productionInputs = [
    ...listFiles(path.join(projectRoot, 'src')),
    ...listFiles(path.join(projectRoot, 'data')),
    path.join(projectRoot, 'next.config.mjs'),
    path.join(projectRoot, 'vercel.json'),
    path.join(projectRoot, 'package.json'),
    path.join(projectRoot, 'pnpm-lock.yaml'),
  ].filter((pathname) => (
    fs.existsSync(pathname)
    && !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(pathname)
    && !pathname.includes(`${path.sep}__snapshots__${path.sep}`)
  ));
  const newestInput = Math.max(0, ...productionInputs.map((pathname) => fs.statSync(pathname).mtimeMs));
  const oldestManifest = Math.min(...requiredPaths.map((pathname) => fs.statSync(pathname).mtimeMs));

  if (newestInput > oldestManifest) {
    throw new Error(
      'The Next build is older than production inputs. Re-run next build before validating architecture baselines.',
    );
  }
}

function extractRouteHandlers(projectRoot: string): JsonValue[] {
  const appRoot = path.join(projectRoot, 'src', 'app');
  return listFiles(appRoot)
    .filter((pathname) => /[/\\]route\.[cm]?[jt]sx?$/.test(pathname))
    .map((pathname) => {
      const source = fs.readFileSync(pathname, 'utf8');
      const sourceFile = ts.createSourceFile(pathname, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const methods = new Set<string>();
      const config: Record<string, JsonValue> = {};
      for (const statement of sourceFile.statements) {
        if (ts.isFunctionDeclaration(statement) && statement.name && hasExportModifier(statement)) {
          if ((HTTP_METHODS as readonly string[]).includes(statement.name.text)) methods.add(statement.name.text);
        }
        if (ts.isVariableStatement(statement) && hasExportModifier(statement)) {
          for (const declaration of statement.declarationList.declarations) {
            if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
            const name = declaration.name.text;
            if ((HTTP_METHODS as readonly string[]).includes(name)) methods.add(name);
            if (ROUTE_CONFIG_EXPORTS.has(name)) {
              const value = literalValue(declaration.initializer);
              if (value !== undefined) config[name] = value;
            }
          }
        }
      }
      const relativeDirectory = slashPath(path.relative(appRoot, path.dirname(pathname)));
      const routePath = `/${relativeDirectory.split('/').filter((segment) => (
        segment && !segment.startsWith('(') && !segment.startsWith('@')
      )).join('/')}`.replace(/\/$/, '') || '/';
      return toJsonValue({
        routePath,
        methods: HTTP_METHODS.filter((method) => methods.has(method)),
        config,
      });
    })
    .sort((left, right) => compareCodeUnits(stableJson(left), stableJson(right)));
}

function hasExportModifier(node: ts.Node): boolean {
  return ts.canHaveModifiers(node)
    && Boolean(ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword));
}

function literalValue(node: ts.Expression): JsonValue | undefined {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  return undefined;
}

function sanitizeRules(rules: unknown[]): Array<Record<string, JsonValue>> {
  const allowedKeys = new Set([
    'source', 'destination', 'has', 'missing', 'headers', 'locale', 'basePath',
    'statusCode', 'permanent', 'continue', 'src', 'dest', 'transforms',
  ]);
  return rules
    .filter((rule): rule is Record<string, unknown> => typeof rule === 'object' && rule !== null)
    .map((rule) => Object.fromEntries(
      Object.entries(rule)
        .filter(([key]) => allowedKeys.has(key))
        .map(([key, value]) => [
          key,
          key === 'transforms' ? sanitizeTransforms(value) : toJsonValue(value),
        ]),
    ));
}

function sanitizeTransforms(value: unknown): JsonValue {
  if (!Array.isArray(value)) return [];
  return toJsonValue(value
    .filter((transform): transform is Record<string, unknown> => (
      typeof transform === 'object' && transform !== null
    ))
    .map((transform) => ({
      ...(typeof transform.type === 'string' ? { type: transform.type } : {}),
      ...(typeof transform.op === 'string' ? { op: transform.op } : {}),
      ...(typeof transform.target === 'object' && transform.target !== null
        ? { target: toJsonValue(transform.target) }
        : {}),
      ...(transform.args !== undefined ? { args: toJsonValue(transform.args) } : {}),
    })));
}

function isInternalNextRewrite(rule: Record<string, JsonValue>): boolean {
  const serialized = JSON.stringify(rule);
  return /:nxt[IP]|\/\(\.\.?\)/.test(serialized);
}

function extractVercelRoutes(projectRoot: string): JsonValue[] {
  const pathname = path.join(projectRoot, 'vercel.json');
  if (!fs.existsSync(pathname)) return [];
  const config = readJsonFile(pathname) as { routes?: unknown[] };
  return sanitizeRules(config.routes ?? []);
}
