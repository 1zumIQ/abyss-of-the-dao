/**
 * The Check workflow's plan: which `pnpm check` tasks miss the Turbo cache,
 * and how to split them over GitHub-hosted jobs of two cores each. A job
 * runs the tasks it is given, so the split decides only how long the check
 * takes, never what it checks: every missed task is in exactly one shard.
 */

/** The two `pnpm check` stages, which run with different concurrency. */
export const planStages = ['static', 'test'] as const;
export type PlanStage = typeof planStages[number];

/** One task of `turbo run --dry=json`, with the cache state of the checkout it ran in. */
export type PlanDryRunTask = Readonly<{
  taskId: string;
  hash: string;
  command: string;
  dependencies: readonly string[];
  dependents: readonly string[];
  cache: Readonly<{ status: string }>;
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
 * Weights are the seconds a task last took on a hosted runner, so a shard at
 * the target runs about four minutes after a minute and a half of setup.
 * The first hosted run of every task took about 3,400 s in all: twelve jobs
 * keep a fully uncached check under eight minutes. `.github/actions/check-setup`
 * restores one cache entry per possible shard.
 */
export const checkPlanLimits: PlanLimits = { targetWeight: 240, maxShards: 12 };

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

/** The task hash a Turbo cache file belongs to: `<hash>.tar.zst`, `<hash>-meta.json` or `<hash>-manifest.json`. */
export function cacheEntryHash(fileName: string): string | null {
  return /^([0-9a-f]{16})(?:\.tar\.zst|-meta\.json|-manifest\.json)$/u.exec(fileName)?.[1] ?? null;
}

/**
 * The cache files to delete before a job saves its cache. `current` keeps the
 * entries of this checkout's tasks, so a saved cache never grows with tasks
 * the tree no longer has; `added` keeps only what this job wrote since
 * `before`, the part a later run has to merge with the rest.
 */
export function cacheFilesToDrop(
  files: readonly string[],
  keep: Readonly<{ kind: 'current'; hashes: ReadonlySet<string> } | { kind: 'added'; before: ReadonlySet<string> }>,
): string[] {
  return files.filter((file) => {
    if (keep.kind === 'added') return keep.before.has(file);
    const hash = cacheEntryHash(file);
    return hash === null || !keep.hashes.has(hash);
  });
}
