import { isScriptless } from '../turbo-dry-run.ts';
import type { PlanDryRunTask } from './plan.ts';

type Workload = {
  name: string;
  tasks: string[];
  browsers?: 'chromium' | 'chromium webkit';
  concurrency?: number;
  args?: string[];
  preview?: boolean;
  history?: boolean;
  shareWith?: string;
  combined?: boolean;
};

// Start long suites first. Playwright arguments must reach both the dry run
// and execution so that each job has its own Turbo hash. Each Wiki suite is a
// task of its own that hashes only the zones it starts, so a change replays
// only the suites whose runtime it reaches.
const wikiSuite = (suite: string, workers: number): Workload => ({
  name: `Wiki ${suite}`,
  tasks: [`test:wiki-${suite}`],
  browsers: 'chromium',
  args: [
    '--no-deps', `--workers=${workers}`, '--grep-invert', '@performance-budget',
    ...(suite === 'layout' || suite === 'routing' ? ['--fully-parallel'] : []),
  ],
});
const capabilities = (name: string, owners: string[]): Workload => ({
  name,
  tasks: owners.map((owner) => `@daoyuan/${owner}#test:e2e`),
  browsers: 'chromium',
  concurrency: 2,
});

export const fullWorkloads: Workload[] = [
  // Both long suites can start immediately. Each runs two Playwright workers.
  capabilities('Editor & Previewer', ['editor', 'previewer']),
  // Four cores leave capacity for the zones and the signed Workshop fixture.
  { ...wikiSuite('cross-zone', 3), history: true },
  // Each Wiki server serves hundreds of modules per fresh document. Keep
  // two browsers per server and distribute long specs across both workers.
  ...['pages', 'routing', 'layout'].map((suite): Workload => ({
    ...wikiSuite(suite, 2), history: true,
  })),
  capabilities('Capabilities', ['registry', 'notifications', 'workshop-client', 'ui', 'release-presentation']),
  // Standalone fixtures can use all four cores without competing with a Wiki server.
  wikiSuite('fixtures', 4),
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
  { name: 'World map', tasks: ['@daoyuan/world-map#test:e2e'], browsers: 'chromium webkit', shareWith: 'Workshop runtime' },
  { name: 'Native lint smoke', tasks: ['test:smoke:native-lint'], shareWith: 'Character Creator' },
];

// Skip whole dry runs when none of their
// targets changed. Bare names such as "build" still need package resolution.
export function selectedWorkloads(affected?: ReadonlySet<string>): Workload[] {
  if (!affected) return fullWorkloads;
  const names = new Set([...affected].map((id) => id.slice(id.indexOf('#') + 1)));
  return fullWorkloads.flatMap((job) => {
    const tasks = job.tasks.filter((target) => affected.has(target) || names.has(target));
    return tasks.length ? [{ ...job, tasks }] : [];
  });
}

// Share setup in larger matrices and keep small selections independent.
const shareSetupThreshold = 6;
export function fullRunners(selected: readonly Workload[]): Workload[] {
  const runners: Workload[] = [];
  for (const job of selected) {
    const host = runners.length >= shareSetupThreshold && job.shareWith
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

// Jobs with identical Turbo options can share a dry run. Keep each job's
// verification budget and execution decision independent.
export function dryRunGroups(jobs: readonly Workload[]): Workload[][] {
  const groups = new Map<string, Workload[]>();
  for (const job of jobs) {
    const key = JSON.stringify([job.preview, turboArgs({ ...job, tasks: [] })]);
    const group = groups.get(key);
    if (group) group.push(job);
    else groups.set(key, [job]);
  }
  return [...groups.values()];
}

// Resolve bare task names against the current graph, including requested
// builds that are also dependencies of another target in the same batch.
export function requestedTasks<T extends PlanDryRunTask>(
  targets: readonly string[], tasks: readonly T[], affected?: ReadonlySet<string>,
): T[] {
  const executable = tasks.filter((task) => !isScriptless(task));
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
