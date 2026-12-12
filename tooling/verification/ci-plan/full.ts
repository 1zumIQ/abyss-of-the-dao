import type { PlanDryRunTask } from './plan.ts';

type Workload = {
  name: string;
  tasks: string[];
  runner?: 'jog-4vcpu';
  browsers?: 'chromium' | 'chromium webkit';
  concurrency?: number;
  args?: string[];
  preview?: boolean;
  history?: boolean;
  shareWith?: string;
  combined?: boolean;
};

// Start long suites first. Playwright arguments must reach both the
// dry run and execution so that each shard has its own Turbo hash.
const wikiShards = 2;
export const fullWorkloads: Workload[] = [
  ...Array.from({ length: wikiShards }, (_, index): Workload => ({
    name: `Wiki apps (${index + 1}/${wikiShards})`,
    tasks: ['test:wiki-apps'],
    history: true,
    runner: 'jog-4vcpu',
    browsers: 'chromium',
    args: ['--no-deps', '--workers=3', '--grep-invert', '@performance-budget', `--shard=${index + 1}/${wikiShards}`],
  })),
  {
    name: 'Capabilities',
    tasks: ['ui', 'editor', 'previewer', 'registry', 'release-presentation', 'notifications', 'workshop-client']
      .map((owner) => `@daoyuan/${owner}#test:e2e`),
    browsers: 'chromium',
    runner: 'jog-4vcpu',
    concurrency: 2,
  },
  { name: 'Workshop Cloudflare preview', tasks: ['test:e2e:cloudflare-preview:default'], browsers: 'chromium webkit' },
  { name: 'Auth', tasks: ['test:auth-cookie-flow', 'test:auth-dpop-flow'], browsers: 'chromium webkit' },
  {
    name: 'Wiki performance',
    tasks: ['test:built-cache', 'test:wiki-interactions'],
    browsers: 'chromium',
    preview: true,
    history: true,
  },
  { name: 'Workshop runtime', tasks: ['test:workshop-runtime'], browsers: 'chromium webkit' },
  { name: 'Workshop composition', tasks: ['test:e2e:composition'], browsers: 'chromium' },
  { name: 'Build & Worker', tasks: ['build', 'test:worker-entries'], concurrency: 2, history: true },
  { name: 'Character Creator', tasks: ['test:character-creator-artifact'], browsers: 'chromium', history: true },
  { name: 'Tavern transport', tasks: ['test:e2e:transport'], browsers: 'chromium webkit', shareWith: 'Workshop runtime' },
  { name: 'Native lint smoke', tasks: ['test:smoke:native-lint'], shareWith: 'Character Creator' },
];

// Skip whole dry runs (including both Wiki shards) when none of their
// targets changed. Bare names such as "build" still need package resolution.
export function selectedWorkloads(affected?: ReadonlySet<string>): Workload[] {
  if (!affected) return fullWorkloads;
  const names = new Set([...affected].map((id) => id.slice(id.indexOf('#') + 1)));
  return fullWorkloads.flatMap((job) => {
    const tasks = job.tasks.filter((target) => affected.has(target) || names.has(target));
    return tasks.length ? [{ ...job, tasks }] : [];
  });
}

// Only pack the short tail when it would queue behind another job.
// Keep the long suites and partially cached runs free to start in parallel.
export const fullParallelism = 6;
export function fullRunners(selected: readonly Workload[]): Workload[] {
  const runners: Workload[] = [];
  for (const job of selected) {
    const host = runners.length >= fullParallelism && job.shareWith
      ? runners.find((runner) => runner.name === job.shareWith)
      : undefined;
    if (host) {
      host.name += ` + ${job.name}`;
      host.tasks.push(...job.tasks);
      host.combined = true;
    } else {
      runners.push({ ...job, tasks: [...job.tasks] });
    }
  }
  return runners;
}

export function turboArgs(job: Workload): string[] {
  return [...job.tasks, `--concurrency=${job.concurrency ?? 1}`, '--output-logs=new-only',
    ...(job.combined ? ['--continue=dependencies-successful'] : []),
    ...(job.args ? ['--', ...job.args] : [])];
}

// Resolve bare task names against the current graph, including requested
// builds that are also dependencies of another target in the same batch.
export function requestedTasks<T extends PlanDryRunTask>(
  targets: readonly string[], tasks: readonly T[], affected?: ReadonlySet<string>,
): T[] {
  const executable = tasks.filter((task) => task.command !== '<NONEXISTENT>');
  return targets.flatMap((target) => {
    const selected = executable.filter(({ taskId }) => taskId === target || taskId.endsWith(`#${target}`));
    if (!selected.length) throw new Error(`No executable Turbo task for ${target}`);
    return affected ? selected.filter(({ taskId }) => affected.has(taskId)) : selected;
  });
}

// Only send misses to the runner. If a consumer needs a cached build,
// Turbo still restores it through the dependency graph.
export function remainingWork(job: Workload, tasks: readonly PlanDryRunTask[]): Workload | undefined {
  const misses = tasks.filter((task) => task.cache.status !== 'HIT').map((task) => task.taskId);
  return misses.length ? { ...job, tasks: misses } : undefined;
}
