import { pathInventoryVariable } from '../path-inventory.ts';

/**
 * The Check workflow's plan: which `pnpm check` tasks miss the Turbo cache,
 * and how to split them across runners. Every missed task belongs to
 * exactly one shard, regardless of the timing estimates.
 */

// These files can change the graph, the runner environment or the commands
// passed to Turbo itself. They are not all inputs of individual tasks.
export function requiresCompletePlan(paths: readonly string[], env: NodeJS.ProcessEnv): boolean {
  return env.FULL_LABEL === 'true' || env.TURBO_FORCE === 'true' || paths.some((file) => [
    'package.json', 'pnpm-workspace.yaml', 'tsconfig.json', 'turbo.json', '.gitattributes',
    '.github/workflows/check.yml', '.github/actions/check-setup/action.yml',
    '.github/actions/check-setup/install-browsers.sh',
  ].includes(file) || file.endsWith('/turbo.json') || file.startsWith('tooling/verification/ci-plan/')
    || (file.startsWith('patches/') && file.endsWith('.patch')));
}

/** Verify generated outputs when their sources or build inputs change. */
export function integrityChecks(paths: readonly string[]): { database: boolean; wasm: boolean } {
  const shared = paths.some((file) => [
    'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'turbo.json',
    '.github/workflows/check.yml', '.github/actions/check-setup/action.yml',
  ].includes(file) || (file.startsWith('patches/') && file.endsWith('.patch')));
  return {
    database: shared || paths.some((file) => file.startsWith('packages/database/')
      || file === 'packages/config/package.json' || file.startsWith('packages/config/tsconfig/')
      || file.startsWith('apps/workshop/drizzle.')),
    wasm: shared || paths.some((file) => file.startsWith('.github/actions/solver-toolchain/')
      || /^packages\/previewer\/(solver\/|generated\/resolver|package\.json$|turbo\.json$)/u.test(file)),
  };
}

/** The two `pnpm check` stages, which run with different concurrency. */
export const planStages = ['static', 'test'] as const;
export type PlanStage = typeof planStages[number];

/** One task of `turbo run --dry=json`, with the cache state of the checkout it ran in. */
export type PlanDryRunTask = Readonly<{
  taskId: string;
  command: string;
  dependencies: readonly string[];
  dependents: readonly string[];
  cache: Readonly<{ status: string }>;
  environmentVariables?: Readonly<{ specified?: Readonly<{ env?: readonly string[] }> }>;
}>;

/**
 * A task that hashes the path inventory reads which files exist. Turbo's
 * affected query matches changed files against task inputs, so it cannot see
 * a path added elsewhere; a change that adds, deletes or renames a path
 * selects these tasks too.
 */
export function readsPathInventory(task: PlanDryRunTask): boolean {
  return task.environmentVariables?.specified?.env?.includes(pathInventoryVariable) ?? false;
}

export type MissedTask = Readonly<{ taskId: string; stage: PlanStage; weight: number }>;

/** The tasks one job runs, by stage. */
export type Shard = Readonly<Record<PlanStage, readonly string[]>>;

export type PlanLimits = Readonly<{
  /** The weight one job should carry; a plan adds jobs rather than exceed it. */
  targetWeight: number;
  maxShards: number;
}>;

/**
 * Weights estimate task seconds. Reserve time for planning and setup.
 * Cap fanout even when a branch starts without remote entries.
 */
export const checkPlanLimits: PlanLimits = { targetWeight: 120, maxShards: 6 };

// The rebaseline check archives migrations from a pinned historical commit.
export function shardDepth(shard: Shard): 0 | 1 {
  return shard.test.includes('@daoyuan/database#db:verify-rebaseline') ? 0 : 1;
}

const scriptless = '<NONEXISTENT>';

/** The weight of a task no measurement names: the median of those measured. */
export function defaultWeight(weights: Readonly<Record<string, number>>): number {
  const sorted = Object.values(weights).sort((left, right) => left - right);
  return sorted.length === 0 ? 1 : sorted[Math.floor(sorted.length / 2)];
}

/**
 * The tasks of a stage that the stage's command asked for and the cache
 * misses. A task something else in the run depends on, such as a data build,
 * is not planned by itself: Turbo runs it with the task that needs it, so
 * its weight counts toward each planned task that reaches it.
 */
export function missedTasks(
  stage: PlanStage,
  tasks: readonly PlanDryRunTask[],
  weights: Readonly<Record<string, number>>,
): MissedTask[] {
  const byId = new Map(tasks.map((task) => [task.taskId, task]));
  const fallback = defaultWeight(weights);
  const runs = (task: PlanDryRunTask) => task.command !== scriptless && task.cache.status !== 'HIT';
  const weigh = (root: PlanDryRunTask): number => {
    const seen = new Set<string>([root.taskId]);
    const pending = [root];
    let weight = 0;
    for (let task = pending.pop(); task !== undefined; task = pending.pop()) {
      if (runs(task)) weight += weights[task.taskId] ?? fallback;
      for (const id of task.dependencies) {
        const dependency = byId.get(id);
        if (dependency === undefined || seen.has(id)) continue;
        seen.add(id);
        pending.push(dependency);
      }
    }
    return weight;
  };
  return tasks
    .filter((task) => task.dependents.length === 0 && runs(task))
    .map((task) => ({ taskId: task.taskId, stage, weight: weigh(task) }));
}

/**
 * Splits the missed tasks over the fewest jobs that keep each near the
 * target weight, heaviest task first into the lightest job. The result
 * depends only on the set of tasks, not on the order they arrive in.
 */
export function planShards(missed: readonly MissedTask[], limits: PlanLimits): Shard[] {
  if (missed.length === 0) return [];
  const total = missed.reduce((sum, task) => sum + task.weight, 0);
  const count = Math.max(1, Math.min(limits.maxShards, missed.length, Math.ceil(total / limits.targetWeight)));
  const bins = Array.from({ length: count }, () => ({ load: 0, tasks: [] as MissedTask[] }));
  const ordered = [...missed].sort((left, right) => right.weight - left.weight
    || (left.taskId < right.taskId ? -1 : left.taskId > right.taskId ? 1 : 0));
  for (const task of ordered) {
    // Equal loads go to the job with fewer tasks, so no job stays empty.
    const lightest = bins.reduce((best, bin) => (
      bin.load < best.load || (bin.load === best.load && bin.tasks.length < best.tasks.length) ? bin : best
    ));
    lightest.load += task.weight;
    lightest.tasks.push(task);
  }
  const ids = (bin: typeof bins[number], stage: PlanStage) => bin.tasks
    .filter((task) => task.stage === stage)
    .map(({ taskId }) => taskId)
    .sort();
  return bins.map((bin) => ({ static: ids(bin, 'static'), test: ids(bin, 'test') }));
}
