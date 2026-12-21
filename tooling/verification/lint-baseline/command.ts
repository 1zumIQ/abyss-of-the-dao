import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { composeOxlintConfig } from '../lint-config/oxlint.mjs';
import {
  baselineFileName,
  formatBaseline,
  owningWorkspace,
  readBaseline,
  workspacePatterns,
  type Baseline,
} from './baseline.mjs';

/** The rules held to a baseline. Every other rule fails on its first violation. */
const ratchetRules = [
  'daoyuan-effect/no-patched-time',
  'daoyuan-effect/no-promise-plumbing',
  'daoyuan-effect/no-timer-seam',
  'daoyuan-effect/no-try-await',
  'daoyuan-errors/no-defect-as-failure',
  'daoyuan-errors/no-silent-swallow',
] as const;

const verificationRoot = fileURLToPath(new URL('../', import.meta.url));
const oxlintBinary = path.join(verificationRoot, 'node_modules/.bin/oxlint');

type RuleSetting = string | number | [string | number, ...unknown[]];
type OxlintOverride = { files: string[]; excludeFiles?: string[]; rules?: Record<string, RuleSetting> } & Record<string, unknown>;
type OxlintConfig = {
  rules?: Record<string, RuleSetting>;
  overrides?: OxlintOverride[];
  jsPlugins?: Array<{ name: string; specifier: string }>;
  options?: Record<string, unknown>;
} & Record<string, unknown>;

const lintOptionsWithValues = new Set(['--max-warnings', '--format', '-f', '--config', '-c', '--tsconfig', '--ignore-pattern', '--ignore-path']);

/**
 * The positional targets of a workspace's `lint` script, which runs
 * `tooling/verification/lint.mjs <targets> [options]`. Empty when the
 * workspace has no such script.
 */
export function lintTargets(lintScript: string | undefined): string[] {
  if (lintScript === undefined) return [];
  const tokens = lintScript.split(/\s+/u).filter(Boolean);
  const runner = tokens.findIndex((token) => token.endsWith('/lint.mjs'));
  if (runner === -1) return [];
  const targets: string[] = [];
  for (let index = runner + 1; index < tokens.length; index++) {
    const token = tokens[index];
    if (token === '&&' || token === ';' || token === '|') break;
    if (token.startsWith('-')) {
      if (!token.includes('=') && lintOptionsWithValues.has(token)) index++;
      continue;
    }
    targets.push(token);
  }
  return targets;
}

/**
 * A scope that holds a ratchet rule with `baseline: false` has finished with
 * it: every site there fails, and no baseline may record one, so collection
 * leaves it out.
 */
function holdsWithoutBaseline(setting: RuleSetting): boolean {
  if (!Array.isArray(setting)) return false;
  const options = setting[1] as { baseline?: unknown } | undefined;
  return options?.baseline === false;
}

function keepRatchetRules(rules: Record<string, RuleSetting> | undefined): Record<string, RuleSetting> {
  const kept: Record<string, RuleSetting> = {};
  for (const [rule, setting] of Object.entries(rules ?? {})) {
    if (!(ratchetRules as readonly string[]).includes(rule)) continue;
    const severity = Array.isArray(setting) ? setting[0] : setting;
    kept[rule] = severity === 'off' || severity === 0 || holdsWithoutBaseline(setting) ? 'off' : ['error', { baseline: false }];
  }
  return kept;
}

/**
 * The repository's Oxlint configuration reduced to the ratchet rules, with
 * their baselines ignored so every site is reported. File scopes, ignores and
 * environments are unchanged; type-aware rules are dropped, so it runs fast.
 */
function collectionConfig(source: OxlintConfig, sourceDir: string): OxlintConfig {
  const plugins = new Set(ratchetRules.map((rule) => rule.split('/')[0]));
  return {
    ...source,
    $schema: undefined,
    options: { ...source.options, typeAware: false, reportUnusedDisableDirectives: 'off' },
    rules: keepRatchetRules(source.rules),
    overrides: (source.overrides ?? [])
      .map((override) => ({ ...override, rules: keepRatchetRules(override.rules) }))
      .filter((override) => Object.keys(override.rules).length > 0),
    jsPlugins: (source.jsPlugins ?? [])
      .filter((plugin) => plugins.has(plugin.name))
      .map((plugin) => ({ ...plugin, specifier: path.resolve(sourceDir, plugin.specifier) })),
  };
}

type Diagnostic = { code?: string; filename?: string };

/** `daoyuan-effect(no-patched-time)` → `daoyuan-effect/no-patched-time`. */
function ruleId(code: string | undefined): string | null {
  const match = code?.match(/^([\w-]+)\(([\w-]+)\)$/u);
  return match ? `${match[1]}/${match[2]}` : null;
}

type WorkspaceLint = Readonly<{ dir: string; targets: readonly string[] }>;

/** Every workspace with a lint command, and its targets relative to its own directory. */
function listLintWorkspaces(repoRoot: string): WorkspaceLint[] {
  const patterns = workspacePatterns(repoRoot);
  const dirs = new Set<string>();
  for (const pattern of patterns) {
    if (!pattern.endsWith('/*')) {
      dirs.add(pattern);
      continue;
    }
    const parent = path.join(repoRoot, pattern.slice(0, -2));
    if (!existsSync(parent)) continue;
    for (const name of readdirNames(parent)) dirs.add(`${pattern.slice(0, -2)}/${name}`);
  }
  return [...dirs].sort().flatMap((dir) => {
    const manifest = path.join(repoRoot, dir, 'package.json');
    if (!existsSync(manifest)) return [];
    const { scripts } = JSON.parse(readFileSync(manifest, 'utf8')) as { scripts?: Record<string, string> };
    const targets = lintTargets(scripts?.lint);
    return targets.length === 0 ? [] : [{ dir, targets }];
  });
}

function readdirNames(dir: string): string[] {
  return readdirSync(dir).filter((name) => existsSync(path.join(dir, name, 'package.json')));
}

/**
 * Counts every ratchet-rule site per baseline owner (the workspace that owns
 * the file) and file, by running Oxlint once over the lint targets of the
 * given workspaces.
 */
function collectViolations(
  repoRoot: string,
  workspaces: readonly WorkspaceLint[],
  sourceConfig = path.join(repoRoot, '.oxlintrc.json'),
): Map<string, Baseline> {
  // The root configuration with every linted workspace's own overrides, as each lint command loads them.
  const source = composeOxlintConfig(workspaces.map(({ dir }) => dir), repoRoot, sourceConfig) as OxlintConfig;
  // Oxlint resolves override globs and ignores relative to its configuration file.
  const configFile = path.join(repoRoot, `.oxlintrc.lint-baseline-${process.pid}.json`);
  const targets = workspaces.flatMap(({ dir, targets: own }) => own
    .map((target) => path.resolve(repoRoot, dir, target))
    .filter((target) => existsSync(target)));
  const owners = new Map<string, Baseline>();
  if (targets.length === 0) return owners;
  writeFileSync(configFile, JSON.stringify(collectionConfig(source, path.dirname(sourceConfig))));
  try {
    const result = spawnSync(oxlintBinary, ['--config', configFile, '--no-ignore', '--format', 'json', ...new Set(targets)], {
      cwd: repoRoot,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    });
    if (result.error) throw result.error;
    let report: { diagnostics?: Diagnostic[] };
    try {
      report = JSON.parse(result.stdout) as { diagnostics?: Diagnostic[] };
    } catch (cause) {
      throw new Error(`Oxlint did not report JSON (exit ${String(result.status)}): ${result.stderr || result.stdout}`, { cause });
    }
    const patterns = workspacePatterns(repoRoot);
    for (const diagnostic of report.diagnostics ?? []) {
      const rule = ruleId(diagnostic.code);
      if (rule === null || !(ratchetRules as readonly string[]).includes(rule) || diagnostic.filename === undefined) continue;
      const relative = path.relative(repoRoot, path.resolve(repoRoot, diagnostic.filename)).split(path.sep).join('/');
      const owner = owningWorkspace(relative, patterns, repoRoot);
      const key = owner === '.' ? relative : relative.slice(owner.length + 1);
      const baseline = owners.get(owner) ?? {};
      owners.set(owner, baseline);
      baseline[rule] ??= {};
      baseline[rule][key] = (baseline[rule][key] ?? 0) + 1;
    }
  } finally {
    rmSync(configFile, { force: true });
  }
  return owners;
}

export type BaselineMode = 'prune' | 'add';

type BaselineChange = Readonly<{
  rule: string;
  file: string;
  before: number;
  after: number;
}>;

/**
 * The next baseline. Pruning only lowers or removes entries: an entry falls
 * to the file's current count, and disappears at zero, including for files
 * that no longer exist or are no longer linted. Adding records the current
 * counts exactly, so it may also raise or add entries.
 */
export function nextBaseline(previous: Baseline, current: Baseline, mode: BaselineMode): Baseline {
  if (mode === 'add') return structuredClone(current);
  const next: Baseline = {};
  for (const [rule, files] of Object.entries(previous)) {
    for (const [file, count] of Object.entries(files)) {
      const kept = Math.min(count, current[rule]?.[file] ?? 0);
      if (kept === 0) continue;
      next[rule] ??= {};
      next[rule][file] = kept;
    }
  }
  return next;
}

function baselineChanges(previous: Baseline, next: Baseline): BaselineChange[] {
  const changes: BaselineChange[] = [];
  for (const rule of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    for (const file of new Set([...Object.keys(previous[rule] ?? {}), ...Object.keys(next[rule] ?? {})])) {
      const before = previous[rule]?.[file] ?? 0;
      const after = next[rule]?.[file] ?? 0;
      if (before !== after) changes.push({ rule, file, before, after });
    }
  }
  return changes.sort((left, right) => left.rule.localeCompare(right.rule) || left.file.localeCompare(right.file));
}

export type BaselineResult = Readonly<{ workspace: string; changes: readonly BaselineChange[]; total: number }>;

/**
 * Prunes (or, with `add`, regenerates) the baselines of the selected
 * workspaces, all by default. A workspace whose baseline becomes empty loses
 * its file.
 */
export function updateBaselines(options: Readonly<{
  repoRoot: string;
  mode: BaselineMode;
  workspaces?: readonly string[];
  sourceConfig?: string;
}>): BaselineResult[] {
  const { repoRoot, mode } = options;
  const all = listLintWorkspaces(repoRoot);
  const selected = options.workspaces === undefined
    ? all
    : all.filter(({ dir }) => options.workspaces?.includes(dir));
  const unknown = (options.workspaces ?? []).filter((dir) => !all.some((workspace) => workspace.dir === dir));
  if (unknown.length > 0) throw new Error(`No workspace with a lint command: ${unknown.join(', ')}.`);
  const current = collectViolations(repoRoot, selected, options.sourceConfig);
  // Root files that a workspace's lint reaches (E2E lints playwright.config.ts) belong to no
  // workspace and have no baseline: recording one would hide them from every lint's checks.
  const root = current.get('.');
  if (mode === 'add' && root !== undefined) {
    const files = [...new Set(Object.values(root).flatMap((counts) => Object.keys(counts)))].sort();
    throw new Error(`Files outside a workspace cannot be baselined; fix their violations first: ${files.join(', ')}.`);
  }
  current.delete('.');
  // A workspace's lint may reach a file another workspace owns; that owner's baseline is updated with it.
  const owners = new Set([...selected.map(({ dir }) => dir), ...current.keys()]);
  const results: BaselineResult[] = [];
  for (const workspace of [...owners].sort()) {
    const dir = path.join(repoRoot, workspace);
    const previous = readBaseline(dir);
    const next = nextBaseline(previous, current.get(workspace) ?? {}, mode);
    const changes = baselineChanges(previous, next);
    const total = Object.values(next).reduce((sum, files) => sum + Object.values(files).reduce((a, b) => a + b, 0), 0);
    if (changes.length > 0) {
      const file = path.join(dir, baselineFileName);
      if (total === 0) rmSync(file, { force: true });
      else writeFileSync(file, formatBaseline(next));
    }
    if (changes.length > 0 || total > 0) results.push({ workspace, changes, total });
  }
  return results;
}
