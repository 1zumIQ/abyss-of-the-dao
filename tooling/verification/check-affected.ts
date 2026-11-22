import { execFile, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { changedPathsSince, mergeBase, trunk, type GitRepository } from './change-surface/git.ts';
import { listWorkspaceDirs } from './module-boundaries/workspaces.ts';

/**
 * `pnpm check:affected`, the pre-commit gate: both `pnpm check` stages on the
 * workspaces changed since the trunk merge base, their dependents and
 * Verification. Turbo's `[<base>]` filter selects a workspace by the files it
 * contains, while a task's cache key also holds `$TURBO_ROOT$` inputs and the
 * tasks it depends on, so the gate runs every workspace when the filter would
 * skip a task whose cache key the change touches.
 */
const stages = ['check:static', 'check:test'] as const;

/** One task of `turbo run --dry=json`; paths and globs are relative to its directory. */
export type DryRunTask = Readonly<{
  taskId: string;
  directory: string;
  command: string;
  dependencies: readonly string[];
  /** The files Turbo hashed. */
  inputs: Readonly<Record<string, string>>;
  /** The declared input globs, `$TURBO_ROOT$` resolved; `!` excludes. */
  resolvedTaskDefinition: Readonly<{ inputs: readonly string[] }>;
}>;

/** The merge base of HEAD with the trunk, which the gate compares the working tree with. */
export function affectedBase(repository: GitRepository): string {
  return mergeBase(repository, trunk(repository), 'HEAD');
}

/** The workspaces changed since `base`, their dependents, and Verification, whose tasks read every workspace. */
export function affectedFilters(base: string): readonly string[] {
  return [`--filter=...[${base}]`, '--filter=@daoyuan/verification'];
}

/**
 * A changed file outside every workspace: root configuration reaches cache
 * keys through `$TURBO_ROOT$` inputs and Turbo's global hash, never through
 * the filter.
 */
export function outsideWorkspaces(changedFiles: readonly string[], workspaces: readonly string[]): string | null {
  const file = changedFiles.find((changed) => !workspaces.some((dir) => changed.startsWith(`${dir}/`)));
  return file === undefined ? null : `${file} lies outside every workspace`;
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

/** Both stages' tasks under `filters`, from Turbo dry runs made side by side. */
async function stageTasks(repository: GitRepository, filters: readonly string[]): Promise<DryRunTask[]> {
  const runs = await Promise.all(stages.map((stage) => promisify(execFile)('pnpm', ['-s', stage, ...filters, '--dry=json'], {
    cwd: repository.root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })));
  return runs.flatMap(({ stdout }) => (JSON.parse(stdout) as { tasks: DryRunTask[] }).tasks);
}

async function runGate(repository: GitRepository): Promise<number> {
  const base = affectedBase(repository);
  const filters = affectedFilters(base);
  const changedFiles = changedPathsSince(repository, base);
  const reason = outsideWorkspaces(changedFiles, listWorkspaceDirs(repository.root))
    ?? await Promise.all([stageTasks(repository, []), stageTasks(repository, filters)])
      .then(([tasks, selected]) => skippedInput(changedFiles, tasks, new Set(selected.map(({ taskId }) => taskId))));
  process.stdout.write(reason === null
    ? `check:affected: workspaces changed since ${base}, their dependents and Verification\n`
    : `check:affected: every workspace: ${reason}\n`);
  for (const stage of stages) {
    const result = spawnSync('pnpm', [stage, ...(reason === null ? filters : [])], {
      cwd: repository.root,
      stdio: 'inherit',
    });
    if (result.error) throw result.error;
    if (result.status !== 0) return result.status ?? 1;
  }
  return 0;
}

// pnpm runs the script from the repository root.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runGate({ root: process.cwd() }).then((status) => {
    process.exitCode = status;
  }, (error: unknown) => {
    process.stderr.write(`check:affected: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
