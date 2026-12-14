import { execFile, spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gateVitestMaxWorkers } from '@daoyuan/config/testing/vitest-budget';
import { changedPathsSince, trunkBase, type GitRepository } from './change-surface/git.ts';
import { lintSources } from './commit-message/check-staged.ts';
import { withPathInventory } from './path-inventory.ts';

/**
 * The gates on the workspaces changed since the trunk merge base, their
 * dependents and Verification. Turbo's `[<base>]` filter selects a workspace
 * by the files it contains, while a task's cache key also holds root files,
 * `$TURBO_ROOT$` inputs and the tasks it depends on, so both gates run every
 * workspace when the filter would skip a task whose cache key the change
 * touches.
 *
 * - `pnpm check:affected` runs both `pnpm check` stages on those workspaces.
 * - `pnpm check:related` runs the static stage the same
 *   way and narrows the suites to the test files that import a changed file.
 * - `pnpm check:quick` skips the dry runs and suites for fast feedback.
 */
const stages = ['check:static', 'check:test'] as const;
type Stage = typeof stages[number];

/** One task of `turbo run --dry=json`; paths and globs are relative to its directory. */
export type DryRunTask = Readonly<{
  taskId: string;
  package?: string;
  directory: string;
  command: string;
  dependencies: readonly string[];
  dependents?: readonly string[];
  /** The files Turbo hashed. */
  inputs: Readonly<Record<string, string>>;
  /** The declared input globs, `$TURBO_ROOT$` resolved; `!` excludes. */
  resolvedTaskDefinition: Readonly<{ inputs: readonly string[] }>;
}>;

/** The newest trunk commit HEAD contains, which the gate compares the working tree with. */
export function affectedBase(repository: GitRepository): string {
  return trunkBase(repository, 'HEAD');
}

/** The workspaces changed since `base`, their dependents, and Verification, whose tasks read every workspace. */
export function affectedFilters(base: string): readonly string[] {
  return [`--filter=...[${base}]`, '--filter=@daoyuan/verification'];
}

/** Root files in every task's cache key: they shape the dependency graph and the task definitions. */
const graphFiles: readonly string[] = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'turbo.json'];

/**
 * A changed file in every task's cache key: one of the root files that shape
 * the graph, or one Turbo's global hash reads. Other files outside the
 * workspaces, such as documentation, matter only to the tasks that hash them,
 * which `skippedInput` finds.
 */
export function everyTaskInput(changedFiles: readonly string[], globalFiles: readonly string[]): string | null {
  const file = changedFiles.find((changed) => graphFiles.includes(changed) || globalFiles.includes(changed));
  return file === undefined ? null : `${file} is in every task's cache key`;
}

/**
 * Whether a declared input glob of `task` that reaches outside its workspace
 * matches `file`, and no exclusion does.
 */
function declaredOutside(task: DryRunTask, file: string): boolean {
  const globs = task.resolvedTaskDefinition.inputs;
  const matches = (glob: string) => path.posix.matchesGlob(file, path.posix.join(task.directory, glob));
  return globs.some((glob) => glob.startsWith('../') && matches(glob))
    && !globs.some((glob) => glob.startsWith('!') && matches(glob.slice(1)));
}

/**
 * A changed file in the cache key of a task the filter skips: in the task's
 * own inputs or in those of a task it depends on. A deleted file is no longer
 * among the files Turbo hashed, so a file that a declared glob outside the
 * task's workspace matches counts too; a deletion inside a workspace needs no
 * glob, because the filter selects that workspace and its dependents.
 */
export function skippedInput(
  changedFiles: readonly string[],
  tasks: readonly DryRunTask[],
  selected: ReadonlySet<string>,
): string | null {
  const byId = new Map(tasks.map((task) => [task.taskId, task]));
  const found = new Map<string, string | null>();
  const changeIn = (taskId: string): string | null => {
    const known = found.get(taskId);
    if (known !== undefined) return known;
    const task = byId.get(taskId)!;
    const hashed = new Set(Object.keys(task.inputs).map((input) => path.posix.join(task.directory, input)));
    const file = changedFiles.find((changed) => hashed.has(changed) || declaredOutside(task, changed))
      ?? task.dependencies.map(changeIn).find((input) => input !== null)
      ?? null;
    found.set(taskId, file);
    return file;
  };
  for (const task of tasks) {
    // Scriptless tasks only carry hashes; the tasks that depend on them run.
    if (selected.has(task.taskId) || task.command === '<NONEXISTENT>') continue;
    const file = changeIn(task.taskId);
    if (file !== null) return `${file} is in the cache key of ${task.taskId}, which the filter skips`;
  }
  return null;
}

const scriptless = '<NONEXISTENT>';
const verification = '@daoyuan/verification';
/** The documentation suite takes about two seconds, so a commit that edits Markdown runs it. */
const documentationTask = `${verification}#test:repo-docs`;
/** Files Vitest relates to tests through the import graph. */
const moduleFile = /\.(?:[cm]?[jt]sx?|vue|css|json)$/u;
/** A plain Vitest run, after any `NAME=value` assignments, such as a probe suite's worker budget. */
const vitestCommand = /^((?:[A-Z][A-Z0-9_]*=\S+\s+)*)vitest run(?:\s+(.*))?$/u;
/** Files that change how a workspace's suites run, whatever imports them. */
const configurationFile = /(?:^|\/)(?:package\.json|turbo\.json|tsconfig[^/]*\.json|[^/]+\.config\.[^/]+|vitest[^/]*setup[^/]*)$/u;

export type RelatedPlan = Readonly<{
  /** Tasks Turbo runs whole, from its cache when their inputs already passed. */
  whole: readonly string[];
  /**
   * Vitest runs narrowed to the test files that import a changed file, with
   * the variables the task's script assigns before `vitest run`.
   */
  related: readonly Readonly<{
    taskId: string;
    directory: string;
    environment: Readonly<Record<string, string>>;
    arguments: readonly string[];
  }>[];
  /** Tasks left to the full gate and CI. */
  deferred: readonly string[];
}>;

/** Whether Vitest can find the tests a change to `file` affects by following imports. */
export function isRelatableFile(file: string): boolean {
  return moduleFile.test(file) && !configurationFile.test(file);
}

/**
 * How check:related runs each selected test task. A Vitest suite runs
 * only the test files that import a changed file, unless something the
 * import graph cannot see changed: a file of its own workspace that no
 * module imports, such as a fixture, a migration or its configuration, or a
 * file outside its workspace that its declared inputs name. Turbo runs those
 * suites whole, and every task that is not a plain `vitest run`. A related
 * run still needs what its task depends on, such as built data, so Turbo
 * runs those dependencies first. Verification's suites read the whole
 * repository rather than import it; they run whole when Verification itself
 * changed and are otherwise left to the full gate, except the
 * documentation suite, which also runs when a Markdown file changed.
 */
export function relatedPlan(changedFiles: readonly string[], selected: readonly DryRunTask[]): RelatedPlan {
  const byId = new Map(selected.map((task) => [task.taskId, task]));
  const whole = new Set<string>();
  const related: RelatedPlan['related'][number][] = [];
  const deferred: string[] = [];
  for (const task of selected) {
    if (task.command === scriptless || (task.dependents ?? []).length > 0) continue;
    const own = changedFiles.filter((file) => file.startsWith(`${task.directory}/`));
    if (task.package === verification) {
      const documents = task.taskId === documentationTask && changedFiles.some((file) => file.endsWith('.md'));
      if (own.length > 0 || documents) whole.add(task.taskId);
      else deferred.push(task.taskId);
      continue;
    }
    const vitest = vitestCommand.exec(task.command);
    if (vitest === null
      || own.some((file) => !isRelatableFile(file))
      || changedFiles.some((file) => declaredOutside(task, file))) {
      whole.add(task.taskId);
      continue;
    }
    related.push({
      taskId: task.taskId,
      directory: task.directory,
      environment: Object.fromEntries((vitest[1] ?? '').split(/\s+/u).filter(Boolean).map((assignment) => {
        const separator = assignment.indexOf('=');
        return [assignment.slice(0, separator), assignment.slice(separator + 1)];
      })),
      arguments: (vitest[2] ?? '').split(/\s+/u).filter(Boolean),
    });
    for (const dependency of task.dependencies) {
      if (byId.get(dependency)?.command !== scriptless && byId.has(dependency)) whole.add(dependency);
    }
  }
  return { whole: [...whole].sort(), related, deferred };
}

type DryRun = Readonly<{ tasks: DryRunTask[]; globalCacheInputs: Readonly<{ files: Readonly<Record<string, string>> }> }>;

/** A stage's Turbo dry run under `filters`. */
async function stageDryRun(repository: GitRepository, stage: Stage, filters: readonly string[]): Promise<DryRun> {
  const { stdout } = await promisify(execFile)('pnpm', ['-s', stage, ...filters, '--dry=json'], {
    cwd: repository.root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  return JSON.parse(stdout) as DryRun;
}

/** Both stages' dry runs under `filters`, made side by side. */
async function gateDryRuns(repository: GitRepository, filters: readonly string[]): Promise<Record<Stage, DryRun>> {
  const [staticRun, testRun] = await Promise.all(stages.map((stage) => stageDryRun(repository, stage, filters)));
  return { 'check:static': staticRun, 'check:test': testRun };
}

function runStage(repository: GitRepository, stage: Stage | 'typecheck', filters: readonly string[]): number {
  const result = spawnSync('pnpm', [stage, ...filters], { cwd: repository.root, stdio: 'inherit' });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

/**
 * The environment of a related Vitest run. A commit hook exports the
 * committing repository (`GIT_INDEX_FILE` and the like); Turbo's strict env
 * never hands it to a test, and a test that builds its own fixture
 * repository would otherwise write into the committing one.
 */
export function relatedTestEnvironment(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(Object.entries(environment).filter(([name]) => !name.startsWith('GIT_'))),
    VITEST_MAX_WORKERS: gateVitestMaxWorkers(environment),
  };
}

/** Runs `plan`: Turbo's whole tasks first, then the related Vitest runs, a few at a time. */
async function runRelated(repository: GitRepository, plan: RelatedPlan, changedFiles: readonly string[]): Promise<number> {
  const env = withPathInventory(repository.root, { ...process.env, VITEST_MAX_WORKERS: gateVitestMaxWorkers() });
  const testEnv = relatedTestEnvironment(process.env);
  if (plan.whole.length > 0) {
    const result = spawnSync(path.join(repository.root, 'node_modules/.bin/turbo'), [
      'run', ...plan.whole, '--output-logs=new-only', '--concurrency=8',
    ], { cwd: repository.root, stdio: 'inherit', env });
    if (result.error) throw result.error;
    if (result.status !== 0) return result.status ?? 1;
  }
  // A deleted file has no importers left that the change did not also touch.
  const files = changedFiles
    .filter(isRelatableFile)
    .map((file) => path.join(repository.root, file))
    .filter((file) => existsSync(file));
  if (files.length === 0 || plan.related.length === 0) return 0;
  const pending = [...plan.related];
  let status = 0;
  const worker = async () => {
    for (let run = pending.shift(); run !== undefined; run = pending.shift()) {
      const cwd = path.join(repository.root, run.directory);
      const child = spawn(path.join(cwd, 'node_modules/.bin/vitest'), [
        'related', '--run', '--passWithNoTests', ...run.arguments, ...files,
      ], { cwd, env: { ...testEnv, ...run.environment }, stdio: ['ignore', 'pipe', 'pipe'] });
      const chunks: Buffer[] = [];
      child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
      child.stderr.on('data', (chunk: Buffer) => chunks.push(chunk));
      const code = await new Promise<number>((resolve, reject) => {
        child.on('error', reject);
        child.on('close', (exit) => resolve(exit ?? 1));
      });
      if (code !== 0) {
        status ||= code;
        process.stdout.write(`check:related: ${run.taskId} failed\n${Buffer.concat(chunks).toString('utf8')}\n`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker));
  return status;
}

async function runGate(repository: GitRepository, gate: 'affected' | 'related' | 'quick'): Promise<number> {
  const base = affectedBase(repository);
  const filters = affectedFilters(base);
  const changedFiles = changedPathsSince(repository, base);
  if (gate === 'quick') {
    const lint = lintSources(changedFiles.filter((file) => existsSync(file)));
    if (lint !== 0) return lint;
    return runStage(repository, 'typecheck', everyTaskInput(changedFiles, []) ? [] : filters);
  }
  const [every, selected] = await Promise.all([gateDryRuns(repository, []), gateDryRuns(repository, filters)]);
  const globalFiles = stages.flatMap((stage) => Object.keys(every[stage].globalCacheInputs.files));
  const reason = everyTaskInput(changedFiles, globalFiles) ?? skippedInput(
    changedFiles,
    stages.flatMap((stage) => every[stage].tasks),
    new Set(stages.flatMap((stage) => selected[stage].tasks).map(({ taskId }) => taskId)),
  );
  process.stdout.write(reason === null
    ? `check:${gate}: workspaces changed since ${base}, their dependents and Verification\n`
    : `check:${gate}: every workspace: ${reason}\n`);
  const scope = reason === null ? filters : [];
  const staticStatus = runStage(repository, 'check:static', scope);
  if (staticStatus !== 0) return staticStatus;
  // A change the filter cannot follow gets the whole gate; Turbo replays what already passed.
  if (gate === 'affected' || reason !== null) return runStage(repository, 'check:test', scope);
  const plan = relatedPlan(changedFiles, selected['check:test'].tasks);
  process.stdout.write(`check:related: ${plan.whole.length} tasks whole, ${plan.related.length} suites narrowed to `
    + `the tests that import a changed file, ${plan.deferred.length} left to the full gate\n`);
  return runRelated(repository, plan, changedFiles);
}

// pnpm runs the script from the repository root.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const gate = process.argv.includes('--quick') ? 'quick' : process.argv.includes('--related') ? 'related' : 'affected';
  runGate({ root: process.cwd() }, gate).then((status) => {
    process.exitCode = status;
  }, (error: unknown) => {
    process.stderr.write(`check:${gate}: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
