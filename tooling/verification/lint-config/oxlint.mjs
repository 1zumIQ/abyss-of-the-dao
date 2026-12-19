/**
 * The Oxlint configuration a lint command loads: the shared root
 * `.oxlintrc.json` plus the `oxlint-overrides.json` of each workspace whose
 * files it lints.
 *
 * Every workspace's Turbo `lint` task hashes the root file, so a rule kept
 * there reruns all of them. A rule for one workspace, such as a file
 * exempted from `no-raw-timers`, lives in that workspace's file, which only its
 * own `lint` hashes. The file holds Oxlint overrides whose globs are
 * relative to the workspace:
 *
 *   { "overrides": [{ "files": ["src/legacy/**"], "rules": { "no-console": "error" } }] }
 *
 * Oxlint's own `extends` resolves the extended file's override globs from the
 * extending file, which breaks the root's repository-relative globs, and it
 * drops `settings` and `ignorePatterns`. So the composition appends each
 * workspace's overrides, with their globs prefixed by the workspace directory,
 * after the root's, and writes the result next to the root file, where Oxlint
 * resolves globs and ignores the same way.
 */
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { workspacePatterns } from '../lint-baseline/baseline.mjs';

const sharedConfigFileName = '.oxlintrc.json';
const workspaceOverridesFileName = 'oxlint-overrides.json';

const defaultRepoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const overrideKeys = new Set(['files', 'excludeFiles', 'rules']);

/**
 * The workspace directory that contains a repository-relative POSIX path, the
 * directory itself included, or `.` for paths outside every workspace.
 */
export function workspaceOf(relativePath, repoRoot = defaultRepoRoot, patterns = workspacePatterns(repoRoot)) {
  const segments = relativePath.split('/');
  for (const pattern of patterns) {
    const parts = pattern.split('/');
    if (segments.length < parts.length) continue;
    const candidate = parts.map((part, index) => (part === '*' ? segments[index] : part));
    if (!candidate.every((part, index) => part === segments[index])) continue;
    const dir = candidate.join('/');
    if (existsSync(path.join(repoRoot, dir, 'package.json'))) return dir;
  }
  return '.';
}

function checkPattern(pattern, source) {
  if (typeof pattern !== 'string' || pattern === '') throw new Error(`${source}: each glob must be a non-empty string.`);
  if (pattern.startsWith('/') || pattern.startsWith('!') || pattern.startsWith('./')
    || pattern.split('/').includes('..')) {
    throw new Error(`${source}: "${pattern}" must be relative to the workspace and stay inside it.`);
  }
}

/**
 * A workspace's overrides with their globs made repository-relative, or none
 * when it has no overrides file. An invalid file is an error, never ignored.
 */
export function readWorkspaceOverrides(dir, repoRoot = defaultRepoRoot) {
  const file = path.join(repoRoot, dir, workspaceOverridesFileName);
  if (!existsSync(file)) return [];
  const source = `${dir}/${workspaceOverridesFileName}`;
  const value = JSON.parse(readFileSync(file, 'utf8'));
  if (value === null || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some((key) => key !== '$schema' && key !== 'overrides')
    || !Array.isArray(value.overrides) || value.overrides.length === 0) {
    throw new Error(`${source}: expected only a non-empty "overrides" list; shared settings belong in ${sharedConfigFileName}.`);
  }
  return value.overrides.map((override, index) => {
    const where = `${source} › overrides[${index}]`;
    if (override === null || typeof override !== 'object' || Array.isArray(override)) throw new Error(`${where}: expected an object.`);
    const extra = Object.keys(override).filter((key) => !overrideKeys.has(key));
    if (extra.length > 0) throw new Error(`${where}: unsupported ${extra.join(', ')}; an override holds files, excludeFiles and rules.`);
    if (!Array.isArray(override.files) || override.files.length === 0) throw new Error(`${where}: "files" must list at least one glob.`);
    if (override.excludeFiles !== undefined && !Array.isArray(override.excludeFiles)) throw new Error(`${where}: "excludeFiles" must be a list.`);
    if (override.rules === null || typeof override.rules !== 'object' || Array.isArray(override.rules)) {
      throw new Error(`${where}: "rules" must map rules to settings.`);
    }
    for (const pattern of [...override.files, ...(override.excludeFiles ?? [])]) checkPattern(pattern, where);
    const rebase = (pattern) => `${dir}/${pattern}`;
    return {
      files: override.files.map(rebase),
      ...(override.excludeFiles === undefined ? {} : { excludeFiles: override.excludeFiles.map(rebase) }),
      rules: override.rules,
    };
  });
}

/**
 * The root configuration with the overrides of the given workspaces appended,
 * so a workspace's own setting wins where both apply. Plugin specifiers are
 * absolute, so the result can be written next to any linted tree.
 */
export function composeOxlintConfig(workspaces, repoRoot = defaultRepoRoot, sharedConfig = path.join(repoRoot, sharedConfigFileName)) {
  if (existsSync(path.join(repoRoot, workspaceOverridesFileName))) {
    throw new Error(`${workspaceOverridesFileName} belongs to a workspace; keep repository-wide rules in ${sharedConfigFileName}.`);
  }
  const config = JSON.parse(readFileSync(sharedConfig, 'utf8'));
  delete config.$schema;
  return {
    ...config,
    overrides: [
      ...(config.overrides ?? []),
      ...[...new Set(workspaces)].sort().filter((dir) => dir !== '.').flatMap((dir) => readWorkspaceOverrides(dir, repoRoot)),
    ],
    jsPlugins: (config.jsPlugins ?? []).map((plugin) => ({
      ...plugin,
      specifier: path.resolve(path.dirname(sharedConfig), plugin.specifier),
    })),
  };
}

/**
 * Runs `run` with the path of the configuration that lints `paths`
 * (repository-relative): the root file itself when none of their workspaces
 * has overrides, otherwise a composed file written into `directory`, the root
 * of the tree being linted, and removed afterwards.
 */
export function withOxlintConfig({ paths, repoRoot = defaultRepoRoot, directory = repoRoot }, run) {
  const patterns = workspacePatterns(repoRoot);
  const workspaces = [...new Set(paths.map((file) => workspaceOf(file, repoRoot, patterns)))]
    .filter((dir) => dir !== '.' && existsSync(path.join(repoRoot, dir, workspaceOverridesFileName)));
  // Oxlint resolves its working directory through symlinks, including temporary index snapshots.
  const root = realpathSync(directory);
  if (workspaces.length === 0 && root === realpathSync(repoRoot)) {
    return run(path.join(root, sharedConfigFileName));
  }
  // Ignored by .gitignore, so a file left by a killed run never reaches a commit or a cache key.
  const file = path.join(root, `.oxlintrc.composed-${process.pid}.json`);
  writeFileSync(file, JSON.stringify(composeOxlintConfig(workspaces, repoRoot)));
  try {
    return run(file);
  } finally {
    rmSync(file, { force: true });
  }
}
