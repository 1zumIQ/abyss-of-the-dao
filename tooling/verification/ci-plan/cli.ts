import { execFile, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gateVitestMaxWorkers } from '@daoyuan/config/testing/vitest-budget';
import {
  cacheEntryHash,
  cacheFilesToDrop,
  checkPlanLimits,
  missedTasks,
  planShards,
  planStages,
  type PlanDryRunTask,
  type PlanStage,
  type Shard,
} from './plan.ts';

/**
 * `pnpm check:ci <command>`, the Check workflow's steps:
 *
 * - `plan` asks Turbo which `pnpm check` tasks miss the restored cache and
 *   splits them over jobs. The planning job runs a single shard itself;
 *   several become the workflow's matrix.
 * - `run` runs one shard, given as `CHECK_STATIC` and `CHECK_TEST`.
 * - `snapshot` and `seal` bracket a job's cache use, so a job saves only
 *   entries worth keeping, and only when it has new ones. `seal` also
 *   records how long the cached tasks took on the runner, beside the
 *   entries, and the next plan weighs tasks by that.
 * - `weights` records how long each task took in this checkout's cache, the
 *   checked-in weights of tasks no runner has measured yet.
 */
const stageScripts: Readonly<Record<PlanStage, string>> = { static: 'check:static', test: 'check:test' };
const weightsFile = fileURLToPath(new URL('./weights.json', import.meta.url));
const solverTask = '#test:resolver-wasm';
/** `measured-base.json` from the planning job, `measured-shard-<n>.json` from a matrix job. */
const measuredFile = /^measured-(?:base|shard-\d+)\.json$/u;

const root = process.cwd();
const stateDir = process.env.RUNNER_TEMP ?? path.join(tmpdir(), 'daoyuan-check-ci');
const planFile = path.join(stateDir, 'check-plan.json');
const snapshotFile = path.join(stateDir, 'turbo-cache-before.json');

type StoredPlan = Readonly<{ hashes: readonly string[]; shards: readonly Shard[] }>;

function output(values: Readonly<Record<string, string>>): void {
  const lines = Object.entries(values).map(([name, value]) => `${name}=${value}\n`).join('');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines);
  else process.stdout.write(lines);
}

type TimedDryRunTask = PlanDryRunTask & { cache: { status: string; timeSaved?: number } };

async function dryRun(stage: PlanStage): Promise<TimedDryRunTask[]> {
  const { stdout } = await promisify(execFile)('pnpm', ['-s', stageScripts[stage], '--dry=json'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  return (JSON.parse(stdout) as { tasks: TimedDryRunTask[] }).tasks;
}

function cacheDir(): string {
  const dir = process.env.TURBO_CACHE_DIR;
  if (!dir) throw new Error('Set TURBO_CACHE_DIR to the Turbo cache directory this job restores and saves.');
  return dir;
}

function cacheFiles(): string[] {
  return existsSync(cacheDir()) ? readdirSync(cacheDir()).sort() : [];
}

/** Seconds each cached task took where it ran: Turbo stores that with the entry. */
function timings(tasks: readonly TimedDryRunTask[]): Record<string, number> {
  return Object.fromEntries(tasks
    .filter((task) => task.command !== '<NONEXISTENT>' && task.cache.status === 'HIT' && (task.cache.timeSaved ?? 0) > 0)
    .map((task) => [task.taskId, Math.max(1, Math.round(task.cache.timeSaved! / 1000))]));
}

/** The timings jobs recorded beside the cache entries; a later file's task wins. */
function readMeasured(): Record<string, number> {
  if (!process.env.TURBO_CACHE_DIR) return {};
  return cacheFiles()
    .filter((file) => measuredFile.test(file))
    .map((file) => JSON.parse(readFileSync(path.join(cacheDir(), file), 'utf8')) as Record<string, number>)
    .reduce<Record<string, number>>((merged, measured) => ({ ...merged, ...measured }), {});
}

/**
 * A task weighs what a runner last measured for it. The checked-in weights
 * cover tasks no restored cache has timed; they come from a faster machine,
 * so they only matter until a run on dev-cf has measured the task.
 */
function readWeights(): Record<string, number> {
  return { ...JSON.parse(readFileSync(weightsFile, 'utf8')) as Record<string, number>, ...readMeasured() };
}

const needsSolver = (shard: Shard | undefined) => shard?.test.some((taskId) => taskId.endsWith(solverTask)) ?? false;

async function plan(): Promise<number> {
  const weights = readWeights();
  const runs = await Promise.all(planStages.map(async (stage) => ({ stage, tasks: await dryRun(stage) })));
  const missed = runs.flatMap(({ stage, tasks }) => missedTasks(stage, tasks, weights));
  const shards = planShards(missed, checkPlanLimits);
  const stored: StoredPlan = {
    hashes: [...new Set(runs.flatMap(({ tasks }) => tasks.map(({ hash }) => hash)))].sort(),
    shards,
  };
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(planFile, JSON.stringify(stored));
  // One shard runs in the planning job, which is already set up. More start
  // as their own jobs as soon as this one ends, so it runs none of them.
  const fanout = shards.length > 1;
  const own = fanout ? undefined : shards[0];
  output({
    static: own?.static.join(' ') ?? '',
    test: own?.test.join(' ') ?? '',
    solver: String(needsSolver(own)),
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
  const summary = [
    '### Check plan',
    '',
    `${missed.length} of ${asked} tasks miss the cache${shards.length === 0 ? '.' : `; ${fanout ? `${shards.length} jobs run` : 'this job runs'} them.`}`,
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
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  else process.stderr.write(summary);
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

function snapshot(): number {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(snapshotFile, JSON.stringify(cacheFiles()));
  return 0;
}

async function seal(keep: string | undefined): Promise<number> {
  const before = new Set(JSON.parse(readFileSync(snapshotFile, 'utf8')) as string[]);
  let drop: string[];
  let measuredName: string;
  // The planning job folds every job's timings into its own file; a matrix job adds its own.
  const measured = { ...readMeasured(), ...timings((await Promise.all(planStages.map(dryRun))).flat()) };
  if (keep === 'added') {
    measuredName = `measured-shard-${process.env.CHECK_SHARD ?? '0'}.json`;
    drop = cacheFilesToDrop(cacheFiles(), { kind: 'added', before });
  } else if (keep === 'current') {
    measuredName = 'measured-base.json';
    const { hashes } = JSON.parse(readFileSync(planFile, 'utf8')) as StoredPlan;
    drop = cacheFilesToDrop(cacheFiles(), { kind: 'current', hashes: new Set(hashes) });
  } else {
    throw new Error('Usage: check:ci seal --keep <current|added>');
  }
  mkdirSync(cacheDir(), { recursive: true });
  writeFileSync(path.join(cacheDir(), measuredName), JSON.stringify(measured));
  drop = drop.filter((file) => file !== measuredName);
  const files = cacheFiles();
  for (const file of drop) rmSync(path.join(cacheDir(), file), { force: true });
  const dropped = new Set(drop);
  const kept = files.filter((file) => !dropped.has(file));
  // Saving a cache that holds nothing its source lacked would only add a copy.
  output({ save: String(kept.some((file) => cacheEntryHash(file) !== null && !before.has(file))) });
  return 0;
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
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case 'plan': return plan();
    case 'run': return run();
    case 'snapshot': return snapshot();
    case 'seal': return seal(args[0] === '--keep' ? args[1] : undefined);
    case 'weights': return weights();
    default: throw new Error('Usage: check:ci <plan|run|snapshot|seal|weights>');
  }
}

main().then((status) => {
  process.exitCode = status;
}, (error: unknown) => {
  process.stderr.write(`check:ci: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
