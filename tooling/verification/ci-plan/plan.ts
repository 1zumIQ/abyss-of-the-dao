import { z } from 'zod';

/**
 * The Check workflow's plan: which `pnpm check` tasks miss the Turbo cache,
 * and how to split them over Jog jobs of two cores each. A job
 * runs the tasks it is given, so the split decides only how long the check
 * takes, never what it checks: every missed task is in exactly one shard.
 */

/** Ready PRs verify generated outputs when their sources or build inputs change. */
export function integrityChecks(paths: readonly string[]): { database: boolean; wasm: boolean } {
  const shared = paths.some((file) => ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'turbo.json'].includes(file)
    || file.startsWith('.github/') || file.startsWith('patches/'));
  return {
    database: shared || paths.some((file) => file.startsWith('packages/database/')
      || file.startsWith('packages/config/') || file.startsWith('apps/workshop/drizzle.')),
    wasm: shared || paths.some((file) => /^packages\/previewer\/(solver\/|generated\/resolver|package\.json$|turbo\.json$)/u.test(file)),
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
  hash?: string;
  resolvedTaskDefinition?: { cache: boolean; outputs: readonly string[] };
}>;

export type MissedTask = Readonly<{ taskId: string; stage: PlanStage; weight: number }>;

/** The tasks one job runs, by stage. */
export type Shard = Readonly<Record<PlanStage, readonly string[]>>;

export type PlanLimits = Readonly<{
  /** The weight one job should carry; a plan adds jobs rather than exceed it. */
  targetWeight: number;
  maxShards: number;
}>;

/**
 * Weights estimate task seconds. Reserve time for the plan and both installs.
 * Cap fanout even when a branch starts without remote entries.
 */
export const checkPlanLimits: PlanLimits = { targetWeight: 150, maxShards: 12 };

const scriptless = '<NONEXISTENT>';

const taskHash = z.string().regex(/^[0-9a-f]{16}$/u);
const prResults = z.strictObject({
  ref: z.string().regex(/^refs\/pull\/\d+\/merge$/u),
  passed: z.record(z.string(), taskHash),
});

/** The result job may publish this candidate only after every selected shard passed. */
export function planPrReuse(tasks: readonly PlanDryRunTask[], ref: string | undefined, previous: unknown) {
  const reused = new Set<string>();
  if (!ref || !prResults.shape.ref.safeParse(ref).success) return { reused, candidate: '' };
  const saved = prResults.safeParse(previous);
  const passed: Record<string, string> = {};
  for (const task of tasks) {
    // A hash certifies a successful check only. Never substitute it for files
    // consumed by a downstream task, or certify a Turbo HEAD lookup as a run.
    if (task.dependents.length || task.command === scriptless || task.cache.status === 'HIT'
      || !task.resolvedTaskDefinition?.cache || task.resolvedTaskDefinition.outputs?.length !== 0
      || !task.hash || !taskHash.safeParse(task.hash).success) continue;
    passed[task.taskId] = task.hash;
    if (saved.success && saved.data.ref === ref && saved.data.passed[task.taskId] === task.hash) {
      reused.add(task.taskId);
    }
  }
  const candidate = Object.keys(passed).length > reused.size ? JSON.stringify({ ref, passed }) : '';
  return { reused, candidate };
}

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
