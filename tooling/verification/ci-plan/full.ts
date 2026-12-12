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
    args: ['--no-deps', '--workers=2', '--grep-invert', '@performance-budget', `--shard=${index + 1}/${wikiShards}`],
  })),
  {
    name: 'Capabilities',
    tasks: ['ui', 'editor', 'previewer', 'registry', 'release-presentation', 'notifications', 'workshop-client']
      .map((owner) => `@daoyuan/${owner}#test:e2e`),
    browsers: 'chromium',
    runner: 'jog-4vcpu',
    concurrency: 2,
  },
  { name: 'Build & Worker', tasks: ['build', 'test:worker-entries'], concurrency: 2, history: true },
  {
    name: 'Wiki performance',
    tasks: ['test:built-cache', 'test:wiki-interactions'],
    browsers: 'chromium',
    runner: 'jog-4vcpu',
    preview: true,
    history: true,
  },
  { name: 'Workshop Cloudflare preview', tasks: ['test:e2e:cloudflare-preview:default'], browsers: 'chromium webkit' },
  { name: 'Workshop runtime', tasks: ['test:workshop-runtime'], browsers: 'chromium webkit' },
  { name: 'Workshop composition', tasks: ['test:e2e:composition'], browsers: 'chromium' },
  { name: 'Character Creator', tasks: ['test:character-creator-artifact'], browsers: 'chromium', history: true },
  { name: 'Auth', tasks: ['test:auth-cookie-flow', 'test:auth-dpop-flow'], browsers: 'chromium webkit' },
  { name: 'Tavern transport', tasks: ['test:e2e:transport'], browsers: 'chromium webkit' },
  { name: 'Native lint smoke', tasks: ['test:smoke:native-lint'] },
];

export function turboArgs(job: Workload): string[] {
  return [...job.tasks, `--concurrency=${job.concurrency ?? 1}`, '--output-logs=new-only',
    ...(job.args ? ['--', ...job.args] : [])];
}

// A successful consumer needs no restored output on the planner. On a
// partial miss Turbo must still materialize dependencies on the runner.
export function workloadMisses(job: Workload, tasks: readonly PlanDryRunTask[]): string[] {
  const executable = tasks.filter((task) => task.command !== '<NONEXISTENT>');
  return job.tasks.flatMap((target) => {
    const selected = executable.filter(({ taskId }) => taskId === target || taskId.endsWith(`#${target}`));
    if (!selected.length) throw new Error(`No executable Turbo task for ${target}`);
    return selected.filter((task) => task.cache.status !== 'HIT').map((task) => task.taskId);
  });
}
