import { execFile, spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gateVitestMaxWorkers } from '@daoyuan/config/testing/vitest-budget';
import { changedPathsSince } from '../change-surface/git.ts';
import {
  checkPlanLimits,
  integrityChecks,
  missedTasks,
  planPrReuse,
  planShards,
  planStages,
  type PlanDryRunTask,
  type PlanStage,
  type Shard,
} from './plan.ts';

/**
 * `pnpm check:ci <command>`, the Check workflow's steps:
 *
 * - `plan` asks Turbo which `pnpm check` tasks miss the cache and
 *   splits them over jobs. The planning job runs a single shard itself;
 *   several become the workflow's matrix.
 * - `run` runs one shard, given as `CHECK_STATIC` and `CHECK_TEST`.
 * - `weights` records how long each task took in this checkout's cache, the
 *   checked-in weights of tasks no runner has measured yet.
 */
const stageScripts: Readonly<Record<PlanStage, string>> = { static: 'check:static', test: 'check:test' };
const weightsFile = fileURLToPath(new URL('./weights.json', import.meta.url));
const solverTask = '#test:resolver-wasm';
const root = process.cwd();

function output(values: Readonly<Record<string, string>>): void {
  const lines = Object.entries(values).map(([name, value]) => `${name}=${value}\n`).join('');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines);
  else process.stdout.write(lines);
}

type TimedDryRunTask = PlanDryRunTask & { cache: { status: string; timeSaved?: number } };

async function dryRun(stage: PlanStage): Promise<TimedDryRunTask[]> {
  const { PR_BASE, PR_DRAFT } = process.env;
  const filters = PR_BASE && PR_DRAFT === 'true' && stage === 'test'
    ? [`--filter=...[${PR_BASE}]`, '--filter=@daoyuan/verification']
    : [];
  const { stdout } = await promisify(execFile)('pnpm', ['-s', stageScripts[stage], '--dry=json', ...filters], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  const { tasks } = JSON.parse(stdout) as { tasks: TimedDryRunTask[] };
  // Nightly and PR reports own Knip. Keep the complete local gate unchanged.
  return tasks.filter(({ taskId }) => taskId !== '@daoyuan/verification#validate:unused'
    && !(PR_BASE && PR_DRAFT === 'true' && taskId.endsWith(solverTask)));
}

/** Seconds each cached task took where it ran: Turbo stores that with the entry. */
function timings(tasks: readonly TimedDryRunTask[]): Record<string, number> {
  return Object.fromEntries(tasks
    .filter((task) => task.command !== '<NONEXISTENT>' && task.cache.status === 'HIT' && (task.cache.timeSaved ?? 0) > 0)
    .map((task) => [task.taskId, Math.max(1, Math.round(task.cache.timeSaved! / 1000))]));
}

const needsSolver = (shard: Shard | undefined) => shard?.test.some((taskId) => taskId.endsWith(solverTask)) ?? false;

function previousPrResults(): unknown {
  if (!process.env.PR_RESULTS_FILE) return undefined;
  try {
    return JSON.parse(readFileSync(process.env.PR_RESULTS_FILE, 'utf8'));
  } catch {
    process.stderr.write('PR results unavailable. Planning without them.\n');
    return undefined;
  }
}

async function plan(): Promise<number> {
  const { PR_BASE, PR_DRAFT } = process.env;
  const checks = integrityChecks(PR_BASE && PR_DRAFT === 'false' ? changedPathsSince({ root }, PR_BASE) : []);
  const weights = JSON.parse(readFileSync(weightsFile, 'utf8')) as Record<string, number>;
  const previous = previousPrResults();
  const runs = await Promise.all(planStages.map(async (stage) => ({ stage, tasks: await dryRun(stage) })));
  const { reused, candidate } = planPrReuse(runs.flatMap(({ tasks }) => tasks), process.env.PR_RESULTS_REF, previous);
  const missed = runs.flatMap(({ stage, tasks }) => missedTasks(stage, tasks, weights))
    .filter(({ taskId }) => !reused.has(taskId));
  const shards = planShards(missed, checkPlanLimits);
  // One shard runs in the planning job, which is already set up. More start
  // as their own jobs as soon as this one ends, so it runs none of them.
  const fanout = shards.length > 1;
  const own = fanout ? undefined : shards[0];
  output({
    candidate,
    static: own?.static.join(' ') ?? '',
    test: own?.test.join(' ') ?? '',
    solver: String(needsSolver(own)),
    database: String(checks.database),
    wasm: String(checks.wasm),
    fanout: String(fanout),
    matrix: JSON.stringify({
      include: (fanout ? shards : []).map((shard, index) => ({
        shard: index + 1,
        static: shard.static.join(' '),
        test: shard.test.join(' '),
        solver: needsSolver(shard),
      })),
    }),
  });
  const asked = runs.reduce((sum, { tasks }) => sum
    + tasks.filter((task) => task.command !== '<NONEXISTENT>' && task.dependents.length === 0).length, 0);
  const weightOf = new Map(missed.map((task) => [task.taskId, task.weight]));
  const counts = `Selected ${asked} checks. Turbo hits ${asked - missed.length - reused.size}. PR hits ${reused.size}. Scheduled ${missed.length} across ${shards.length} shard(s).`;
  const summary = [
    '### Check plan',
    '',
    counts,
    'Counts exclude dependencies, shard-level Turbo hits and pnpm store restores.',
    '',
    ...(fanout ? [
      '| Job | Static tasks | Test tasks | Weight |',
      '| --- | ---: | ---: | ---: |',
      ...shards.map((shard, index) => {
        const weight = [...shard.static, ...shard.test].reduce((sum, taskId) => sum + (weightOf.get(taskId) ?? 0), 0);
        return `| shard ${index + 1} | ${shard.static.length} | ${shard.test.length} | ${Math.round(weight)} |`;
      }),
      '',
    ] : []),
  ].join('\n');
  process.stderr.write(`${counts}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  return 0;
}

function taskIds(variable: string): string[] {
  return (process.env[variable] ?? '').split(/\s+/u).filter(Boolean);
}

function run(): number {
  const cores = availableParallelism();
  const turbo = path.join(root, 'node_modules/.bin/turbo');
  // As `pnpm check` does: static tasks on every core, then the suites, whose
  // Vitest pools each take several workers, on fewer.
  const stages = [
    { tasks: taskIds('CHECK_STATIC'), concurrency: cores, env: {} },
    {
      tasks: taskIds('CHECK_TEST'),
      concurrency: Math.max(1, Math.floor(cores / 2)),
      env: { VITEST_MAX_WORKERS: gateVitestMaxWorkers(process.env, cores) },
    },
  ];
  let status = 0;
  for (const { tasks, concurrency, env } of stages) {
    if (tasks.length === 0) continue;
    // A failed stage does not hide the other's result.
    const result = spawnSync(turbo, ['run', ...tasks, '--output-logs=new-only', `--concurrency=${concurrency}`], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, ...env },
    });
    if (result.error) throw result.error;
    status ||= result.status ?? 1;
  }
  return status;
}

async function weights(): Promise<number> {
  const measured = {
    ...JSON.parse(readFileSync(weightsFile, 'utf8')) as Record<string, number>,
    ...timings((await Promise.all(planStages.map(dryRun))).flat()),
  };
  const sorted = Object.fromEntries(Object.entries(measured).sort(([left], [right]) => (left < right ? -1 : 1)));
  writeFileSync(weightsFile, `${JSON.stringify(sorted, null, 2)}\n`);
  return 0;
}

async function main(): Promise<number> {
  const [command] = process.argv.slice(2);
  switch (command) {
    case 'plan': return plan();
    case 'run': return run();
    case 'weights': return weights();
    default: throw new Error('Usage: check:ci <plan|run|weights>');
  }
}

main().then((status) => {
  process.exitCode = status;
}, (error: unknown) => {
  process.stderr.write(`check:ci: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
