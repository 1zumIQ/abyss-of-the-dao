import path from 'node:path';
import { isTestPath, normalizeProjectPath } from '../module-boundaries/import-policy.ts';
import { findArea, type SourceArea } from '../module-boundaries/rules.ts';

/**
 * Why a changed file counts toward a change's surface. Only production files
 * are grouped by boundary area; the other categories are counted beside them
 * so a change's own code is not confused with its fallout.
 */
export type FileCategory =
  | 'production'
  | 'test'
  | 'fixture'
  | 'tooling'
  | 'configuration'
  | 'registration'
  | 'docs'
  | 'data'
  | 'lockfile';

export const fileCategories: readonly FileCategory[] = [
  'production',
  'test',
  'fixture',
  'tooling',
  'configuration',
  'registration',
  'docs',
  'data',
  'lockfile',
];

export type ChangedFile = {
  path: string;
  /** The path a renamed file had before the change. */
  previousPath?: string;
  /** A package.json whose `exports` or `imports` map changed. */
  entryMapChanged?: boolean;
};

export type ClassifiedFile = {
  path: string;
  category: FileCategory;
  /** The workspace that owns the file, such as `apps/wiki`, or `(root)`. */
  workspace: string;
  /**
   * The boundary area that owns a production file: a registered entry or
   * private area ID, otherwise the app route tree or the workspace path.
   */
  area?: string;
};

/**
 * Boundary registries, whose edits register boundaries rather than change
 * behavior. Each workspace owns a `module-boundaries.ts`; the central
 * config.ts held every registration until 2026-10-25 and stays classified so
 * historical hotspot reports remain comparable.
 */
const registrationFilePattern = /^(?:(?:(?:apps|packages|tooling)\/[^/]+\/|e2e\/)module-boundaries\.ts|tooling\/verification\/module-boundaries\/config\.ts)$/u;

const lockfileNames = new Set(['pnpm-lock.yaml', 'uv.lock', 'Cargo.lock', 'package-lock.json']);

const configurationNames = new Set([
  'package.json',
  'pnpm-workspace.yaml',
  'turbo.json',
  '.npmrc',
  '.nvmrc',
  '.gitignore',
  '.gitattributes',
  '.editorconfig',
  'Cargo.toml',
  'pyproject.toml',
  'rust-toolchain.toml',
  'components.json',
  'vercel.json',
  'worker-configuration.d.ts',
  'cloudflare-runtime.d.ts',
]);

const configurationPattern = /^(?:tsconfig(?:\.[\w-]+)?\.json|wrangler(?:\.[\w-]+)?\.(?:jsonc?|toml)|[\w.-]+\.config\.[cm]?[jt]s|\.env[\w.-]*\.example)$/u;
const fixturePathPattern = /(?:^|\/)(?:__fixtures__|[\w-]*fixtures?)\//u;
const fixtureNamePattern = /\b(?:stubs?|fixtures?)\b/u;
const toolingPathPattern = /^(?:tooling\/|(?:apps|packages)\/[^/]+\/(?:tooling|scripts)\/)/u;

export function classifyFile(
  file: ChangedFile,
  areas: readonly SourceArea[],
): ClassifiedFile {
  const filePath = normalizeProjectPath(file.path);
  const workspace = workspaceOf(filePath);
  const category = categoryOf(filePath, file.entryMapChanged ?? false);
  return category === 'production'
    ? { path: filePath, category, workspace, area: areaOf(filePath, workspace, areas) }
    : { path: filePath, category, workspace };
}

function categoryOf(filePath: string, entryMapChanged: boolean): FileCategory {
  const baseName = path.posix.basename(filePath);
  if (lockfileNames.has(baseName)) return 'lockfile';
  if (registrationFilePattern.test(filePath)) return 'registration';
  if (baseName === 'package.json' && entryMapChanged) return 'registration';
  if (/\.mdx?$/u.test(baseName) || filePath.startsWith('docs/')) return 'docs';
  if (fixturePathPattern.test(filePath) || fixtureNamePattern.test(baseName)) return 'fixture';
  if (isTestPath(filePath) || /(?:^|\/)testing\//u.test(filePath)) return 'test';
  if (
    configurationNames.has(baseName)
    || configurationPattern.test(baseName)
    || filePath.startsWith('.github/')
    || filePath.startsWith('.husky/')
  ) return 'configuration';
  if (filePath.startsWith('packages/data/data/')) return 'data';
  if (toolingPathPattern.test(filePath)) return 'tooling';
  return 'production';
}

function workspaceOf(filePath: string): string {
  const match = filePath.match(/^((?:apps|packages|tooling)\/[^/]+)\//u);
  if (match) return match[1];
  const [first] = filePath.split('/');
  return filePath.includes('/') && first ? first : '(root)';
}

function areaOf(
  filePath: string,
  workspace: string,
  areas: readonly SourceArea[],
): string {
  const registered = findArea(filePath, areas);
  if (registered) return registered.id;
  const routeTree = filePath.match(/^(apps\/[^/]+\/src\/app)\//u)?.[1];
  return routeTree ?? workspace;
}
