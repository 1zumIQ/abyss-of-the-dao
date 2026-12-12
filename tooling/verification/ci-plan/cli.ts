import { execFile, spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { changedPathsSince } from '../change-surface/git.ts';
import { fullParallelism, fullRunners, fullWorkloads, turboArgs, workloadMisses } from './full.ts';
import {
  checkPlanLimits,
  integrityChecks,
  missedTasks,
  planShards,
  planStages,
  shardDepth,
  type PlanDryRunTask,
  type PlanStage,
  type Shard,
} from './plan.ts';

/**
 * `pnpm check:ci <command>`, the Check workflow's steps:
 *
 * - `plan` schedules Fast shards and Full workloads from Turbo misses.
 *   A single shard can run in the planner when no Full jobs are waiting.
 * - `run` runs one shard, given as `CHECK_STATIC` and `CHECK_TEST`.
 * - `weights` records how long each task took in this checkout's cache, the
 *   checked-in weights of tasks no runner has measured yet.
 */
const stageScripts: Readonly<Record<PlanStage, string>> = { static: 'check:static', test: 'check:test' };
const weightsFile = fileURLToPath(new URL('./weights.json', import.meta.url));
const solverTask = '#test:resolver-wasm';
const root = process.cwd();
const turbo = path.join(root, 'node_modules/.bin/turbo');
const full = process.env.CHECK_FULL === 'true';
const draft = process.env.PR_DRAFT === 'true' && !full;

function output(values: Readonly<Record<string, string | boolean>>): void {
  const lines = Object.entries(values).map(([name, value]) => `${name}=${value}\n`).join('');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines);
  else process.stdout.write(lines);
}

type TimedDryRunTask = PlanDryRunTask & { cache: { status: string; timeSaved?: number } };

async function dryRun(stage: PlanStage, database = false): Promise<TimedDryRunTask[]> {
  const { PR_BASE } = process.env;
  const filters = PR_BASE && draft && stage === 'test'
    ? [`--filter=...[${PR_BASE}]`, '--filter=@daoyuan/verification']
    : [];
  const db = database && stage === 'test' ? ['db:check', 'db:verify-rebaseline', 'db:verify-current-lineage'] : [];
  const tasks = await query('pnpm', ['-s', stageScripts[stage], '--dry=json', ...filters, ...db]);
  // Keep the complete manual gate. PR and nightly reports already run Knip.
  const manual = full && process.env.GITHUB_EVENT_NAME === 'workflow_dispatch';
  return tasks.filter(({ taskId }) => (manual || taskId !== '@daoyuan/verification#validate:unused')
    && !(PR_BASE && draft && taskId.endsWith(solverTask)));
}

async function query(command: string, args: string[], env = process.env): Promise<TimedDryRunTask[]> {
  const { stdout } = await promisify(execFile)(command, args, {
    cwd: root,
    env,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  const { tasks } = JSON.parse(stdout) as { tasks: TimedDryRunTask[] };
  return tasks;
}

/** Seconds each cached task took where it ran: Turbo stores that with the entry. */
function timings(tasks: readonly TimedDryRunTask[]): Record<string, number> {
  return Object.fromEntries(tasks
    .filter((task) => task.command !== '<NONEXISTENT>' && task.cache.status === 'HIT' && (task.cache.timeSaved ?? 0) > 0)
    .map((task) => [task.taskId, Math.max(1, Math.round(task.cache.timeSaved! / 1000))]));
}

const needsSolver = (shard: Shard | undefined) => shard?.test.some((taskId) => taskId.endsWith(solverTask)) ?? false;

async function planFull() {
  const selected = [];
  const summary = [];
  // One batch metadata request for all jobs with ordinary inputs. Preview
  // and each Playwright shard need their own environment or arguments.
  const common = fullWorkloads.filter((job) => !job.preview && !job.args);
  const shared = await query(turbo, ['run', '--dry=json', 'build:resolver-wasm', ...common.flatMap((job) => job.tasks)]);
  const wasmCached = shared.some((task) => task.taskId === '@daoyuan/previewer#build:resolver-wasm' && task.cache.status === 'HIT');
  for (const job of fullWorkloads) {
    const args = turboArgs(job);
    const tasks = common.includes(job) ? shared : await query(turbo, ['run', '--dry=json', ...args],
      job.preview ? { ...process.env, CLOUDFLARE_ENV: 'preview' } : process.env);
    const misses = workloadMisses(job, tasks);
    summary.push(`- ${job.name} — ${misses.length ? misses.join(', ') : 'Turbo hit'}`);
    if (misses.length) selected.push(job);
  }
  const include = fullRunners(selected).map((job) => ({
    name: job.name, runner: job.runner ?? 'jog', browsers: job.browsers,
    preview: job.preview, depth: job.history ? 0 : 1, args: turboArgs(job).join(' '),
  }));
  return { include, summary, wasmCached };
}

async function plan(): Promise<number> {
  const { PR_BASE } = process.env;
  const checks = full && (!PR_BASE || process.env.FULL_LABEL === 'true')
    ? { database: true, wasm: true }
    : integrityChecks(full && PR_BASE ? changedPathsSince({ root }, PR_BASE) : []);
  const weights = JSON.parse(readFileSync(weightsFile, 'utf8')) as Record<string, number>;
  // Overlap the independent remote lookups. Only one Full query runs
  // alongside the two Fast stages on the planning runner.
  const [runs, verify] = await Promise.all([
    Promise.all(planStages.map(async (stage) => ({ stage, tasks: await dryRun(stage, checks.database) }))),
    full ? planFull() : { include: [], summary: [], wasmCached: false },
  ]);
  const missed = runs.flatMap(({ stage, tasks }) => missedTasks(stage, tasks, weights));
  const shards = planShards(missed, checkPlanLimits);
  // Inline only when no Full job is waiting and the shallow plan checkout suffices.
  const fanout = shards.length > 1 || (shards.length === 1 && (verify.include.length > 0 || shardDepth(shards[0]) === 0));
  // Keep the uncached Git comparison with the Cargo test, even when
  // Turbo restores the generated WASM. A warm plan needs no extra runner.
  const verificationShard = checks.wasm ? Math.max(0, shards.findIndex(needsSolver)) : -1;
  const shardInputs = (shard: Shard | undefined, index: number) => ({
    static: shard?.static.join(' ') ?? '',
    test: shard?.test.join(' ') ?? '',
    solver: needsSolver(shard) || (verificationShard === index && !verify.wasmCached),
    wasm: verificationShard === index,
  });
  output({
    verify: JSON.stringify({ include: verify.include }),
    workloads: String(verify.include.length),
    parallelism: String(fullParallelism),
    ...(!fanout && shardInputs(shards[0], 0)),
    fanout: String(fanout),
    matrix: JSON.stringify({
      include: (fanout ? shards : []).map((shard, index) => ({
        shard: index + 1,
        depth: shardDepth(shard),
        ...shardInputs(shard, index),
      })),
    }),
  });
  const asked = runs.reduce((sum, { tasks }) => sum
    + tasks.filter((task) => task.command !== '<NONEXISTENT>' && task.dependents.length === 0).length, 0);
  const weightOf = new Map(missed.map((task) => [task.taskId, task.weight]));
  const counts = `Selected ${asked} checks. Turbo hits ${asked - missed.length}. Scheduled ${missed.length} across ${shards.length} shard(s).`;
  const summary = [
    '### Check plan',
    '',
    ...(process.env.GITHUB_SHA ? [`Revision \`${process.env.GITHUB_SHA}\`.`, ''] : []),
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
    ...(full ? ['### Full verification', '', ...verify.summary, ''] : []),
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
  const staticTasks = taskIds('CHECK_STATIC');
  const tests = taskIds('CHECK_TEST');
  const workers = tests.length === 1 ? cores : Math.min(2, cores);
  // Divide the same cores between Turbo tasks and their inner pools.
  const staticConcurrency = Math.max(1, Math.min(cores, staticTasks.length));
  const stages = [
    {
      tasks: staticTasks,
      concurrency: staticConcurrency,
      env: { DAOYUAN_STATIC_WORKERS: String(Math.floor(cores / staticConcurrency)) },
    },
    {
      tasks: tests,
      concurrency: Math.max(1, Math.floor(cores / workers)),
      env: { VITEST_MAX_WORKERS: String(workers) },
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
    ...timings((await Promise.all(planStages.map((stage) => dryRun(stage)))).flat()),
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
