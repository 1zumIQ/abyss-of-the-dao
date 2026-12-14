import { execFile, spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { changedPathsSince, pathListChangedSince, verificationCheckout } from '../change-surface/git.ts';
import { pathInventory, pathInventoryVariable } from '../path-inventory.ts';
import {
  checkManifest,
  planCache,
  previousResults,
  promotedResults,
  verificationBudgetMs,
  verificationSummary,
  type TurboTask,
  type Verdict,
} from './cache.ts';
import { dryRunGroups, fullRunners, fullWorkloads, remainingWork, requestedTasks, selectedWorkloads, turboArgs } from './full.ts';
import {
  checkPlanLimits,
  integrityChecks,
  missedTasks,
  readsPathInventory,
  planShards,
  planStages,
  requiresCompletePlan,
  shardDepth,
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
 * - `groups` rewrites the `test:unit:<name>` tasks of the workspaces with unit
 *   test groups from what each group loads.
 */
const stageScripts: Readonly<Record<PlanStage, string>> = { static: 'check:static', test: 'check:test' };
const weightsFile = fileURLToPath(new URL('./weights.json', import.meta.url));
const solverTask = '@daoyuan/previewer#test:resolver-wasm';
const wasmTask = '@daoyuan/previewer#build:resolver-wasm';
const databaseTasks = ['db:check', 'db:verify-rebaseline', 'db:verify-current-lineage']
  .map((task) => `@daoyuan/database#${task}`);
const root = process.cwd();
const turbo = path.join(root, 'node_modules/.bin/turbo');
const full = process.env.CHECK_FULL === 'true';

function output(values: Readonly<Record<string, string | boolean>>): void {
  const lines = Object.entries(values).map(([name, value]) => `${name}=${value}\n`).join('');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines);
  else process.stdout.write(lines);
}

async function dryRun(stage: PlanStage, database = false): Promise<TurboTask[]> {
  const db = database && stage === 'test' ? databaseTasks : [];
  const tasks = await query('pnpm', ['-s', stageScripts[stage], '--dry=json', ...db]);
  // Keep the complete manual gate. PR and nightly reports already run Knip.
  const manual = full && process.env.GITHUB_EVENT_NAME === 'workflow_dispatch';
  return tasks.filter(({ taskId }) => manual || taskId !== '@daoyuan/verification#validate:unused');
}

// Query the task graph once, including cross-workspace inputs and dependents.
// Cache availability must never decide which tasks a change can affect.
async function affectedTasks(base: string, revision: string) {
  const { stdout } = await promisify(execFile)(turbo, ['query', 'affected', '--base', base, '--head', revision], {
    cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  const { data } = JSON.parse(stdout) as {
    data: { affectedTasks: { items: { fullName: string }[]; length: number } };
  };
  const { items, length } = data.affectedTasks;
  if (items.length !== length || items.some((task) => !task.fullName)) throw new Error('Incomplete Turbo affected tasks');
  return new Set(items.map((task) => task.fullName));
}

async function query(command: string, args: string[], env = process.env): Promise<TurboTask[]> {
  const { stdout } = await promisify(execFile)(command, args, {
    cwd: root,
    env,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  const { tasks } = JSON.parse(stdout) as { tasks: TurboTask[] };
  return tasks;
}

/** Seconds each cached task took where it ran: Turbo stores that with the entry. */
function timings(tasks: readonly TurboTask[]): Record<string, number> {
  return Object.fromEntries(tasks
    .filter((task) => task.command !== '<NONEXISTENT>' && task.cache.status === 'HIT' && (task.cache.timeSaved ?? 0) > 0)
    .map((task) => [task.taskId, Math.max(1, Math.round(task.cache.timeSaved! / 1000))]));
}

const needsSolver = (shard: Shard | undefined) => shard?.test.includes(solverTask) ?? false;

const scheduledBecause: Readonly<Record<Verdict, string>> = {
  pr: '', recorded: '', promoted: '', signed: '', local: '',
  absent: 'no cache entry', forced: 'forced run', unverifiable: 'cannot verify',
  expired: 'entry expired', 'download-error': 'download failed', 'invalid-signature': 'invalid signature',
  budget: 'verification budget exhausted',
};

function origin({ cache, verdict }: TurboTask): string {
  if (cache.source === 'PROMOTED') {
    const [pr, merge] = cache.run?.split(' ') ?? [];
    return `promoted from PR ${pr} (merge ${merge?.slice(0, 9)})`;
  }
  const run = cache.run?.split('-').slice(-2).join('/');
  if (cache.source === 'PR') return `PR run ${run}${verdict === 'recorded' ? ', result only' : ''}`;
  const sha = cache.sha && /^[a-f0-9]{40}$/u.test(cache.sha) ? cache.sha.slice(0, 9) : 'unknown';
  return `${cache.source} (reported SHA ${sha})`;
}

type Selection = {
  cache: ReturnType<typeof planCache>;
  affected?: ReadonlySet<string>;
  /** Whether the change adds, deletes or renames a path, which tasks that read the path list observe. */
  pathsMoved: boolean;
};

async function planStage(stage: PlanStage, database: boolean, { cache, affected, pathsMoved }: Selection) {
  const tasks = await dryRun(stage, database);
  const roots = tasks.filter((task) => task.command !== '<NONEXISTENT>' && !task.dependents.length);
  if (!roots.length) throw new Error(`Empty ${stage} verification plan`);
  if (stage === 'test') {
    requestedTasks([solverTask, ...(database ? databaseTasks : [])], roots);
  }
  const checked = await cache.verifyHits(roots.filter((task) => !affected || affected.has(task.taskId)
    || (pathsMoved && readsPathInventory(task))), `Fast ${stage}`);
  return { stage, tasks: [...tasks.filter((task) => task.dependents.length), ...checked], roots: checked };
}

async function planFull(wasm: boolean, { cache, affected }: Selection) {
  // One metadata request for ordinary inputs, then one per distinct
  // environment and argument list, including the Wiki Playwright options.
  const workloads = selectedWorkloads(affected);
  const common = workloads.filter((job) => !job.preview && !job.args);
  const targets = [...(wasm ? [wasmTask] : []), ...common.flatMap((job) => job.tasks)];
  const shared = targets.length ? await query(turbo, ['run', '--dry=json', ...targets]) : [];
  const verifyShared = cache.verifyHits(requestedTasks(targets, shared, affected), 'Full shared');
  const groups = dryRunGroups(workloads.filter((job) => !common.includes(job)));
  const batches = await Promise.all(groups.map(async (jobs) => {
    const batch = { ...jobs[0]!, tasks: jobs.flatMap((job) => job.tasks) };
    const env = batch.preview ? { ...process.env, CLOUDFLARE_ENV: 'preview' } : process.env;
    const graph = await query(turbo, ['run', '--dry=json', ...turboArgs(batch)], env);
    return Promise.all(jobs.map(async (job) => {
      const tasks = requestedTasks(job.tasks, graph, affected);
      return [job, await cache.verifyHits(tasks, `Full ${job.name}`)] as const;
    }));
  }));
  const separate = new Map(batches.flat());
  const verified = new Map((await verifyShared).map((task) => [task.taskId, task]));
  // The Git comparison restores the generated WASM, which a recorded
  // result alone cannot provide.
  const generated = verified.get(wasmTask);
  const wasmCached = generated?.cache.status === 'HIT' && generated.verdict !== 'recorded';
  const selected = [];
  const summary = [];
  let eligible = 0;
  for (const job of workloads) {
    const tasks = separate.get(job)
      ?? requestedTasks(job.tasks, shared, affected).map((task) => verified.get(task.taskId)!);
    if (!tasks.length) continue;
    eligible++;
    const pending = remainingWork(job, tasks);
    summary.push(`- ${job.name} — ${tasks.length - (pending?.tasks.length ?? 0)}/${tasks.length} hits`,
      ...tasks.map((task) => `  - \`${task.taskId}\` \`${task.hash}\` — ${task.cache.status === 'HIT'
        ? origin(task)
        : `scheduled${task.verdict ? ` (${scheduledBecause[task.verdict]})` : ''}`}`));
    if (pending) selected.push(pending);
  }
  const include = fullRunners(selected).map((job) => ({
    name: job.name, runner: job.runner ?? 'jog', browsers: job.browsers,
    preview: job.preview, depth: job.history ? 0 : 1, args: turboArgs(job).join(' '),
  }));
  const reused = `${eligible - selected.length} of ${eligible}`;
  const counts = `Selected ${eligible}/${fullWorkloads.length} Full workloads. Reused ${reused}. Scheduled ${include.length} jobs.`;
  const checked = [...verified.values(), ...[...separate.values()].flat()];
  return { include, summary: [counts, '', ...summary], reused, wasmCached, checked };
}

async function plan(): Promise<number> {
  const { revision, tree, base } = verificationCheckout({ root }, process.env);
  const paths = base ? changedPathsSince({ root }, base) : [];
  const complete = !base || requiresCompletePlan(paths, process.env);
  const checks = full && complete ? { database: true, wasm: true } : integrityChecks(full ? paths : []);
  const affected = complete ? undefined : await affectedTasks(base, revision);
  // Integrity checks also cover generated files and historical migrations.
  if (checks.database) for (const task of databaseTasks) affected?.add(task);
  if (checks.wasm) {
    affected?.add(solverTask);
    affected?.add(wasmTask);
  }
  const cache = planCache(process.env, previousResults(process.env), fetch, verificationBudgetMs,
    promotedResults(process.env));
  const pathsMoved = Boolean(affected && base && pathListChangedSince({ root }, base));
  const selection = { cache, affected, pathsMoved };
  const weights = JSON.parse(readFileSync(weightsFile, 'utf8')) as Record<string, number>;
  // Overlap the independent remote lookups. Only one Full query runs
  // alongside the two Fast stages on the planning runner.
  const [runs, verify] = await Promise.all([
    Promise.all(planStages.map((stage) => planStage(stage, checks.database, selection))),
    full ? planFull(checks.wasm, selection) : { include: [], summary: [], reused: '', wasmCached: false, checked: [] },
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
    revision,
    tree,
    manifest: checkManifest(process.env, { revision, tree }, verify.checked),
    candidate: cache.candidate(),
    reused: verify.reused,
    verify: JSON.stringify({ include: verify.include }),
    workloads: String(verify.include.length),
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
  const roots = runs.flatMap((run) => run.roots);
  const asked = roots.length;
  const bySource = new Map<string, number>();
  for (const task of roots) {
    if (task.cache.status === 'HIT') bySource.set(origin(task), (bySource.get(origin(task)) ?? 0) + 1);
  }
  const origins = [...bySource].map(([source, count]) => `${source} (${count})`);
  const weightOf = new Map(missed.map((task) => [task.taskId, task.weight]));
  const counts = `Selected ${asked} checks. Turbo hits ${asked - missed.length}. Scheduled ${missed.length} across ${shards.length} shard(s).`;
  const summary = [
    '### Check plan',
    '',
    `Revision \`${revision}\`.${base ? ` Compared with \`${base}\`.` : ''}`,
    affected ? 'Scope: affected tasks and required integrity checks.' : 'Scope: all tasks in the requested tiers.',
    '',
    counts,
    ...(origins.length ? [`Fast hit origins: ${origins.join(', ')}.`] : []),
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
    '### Cache verification',
    '',
    ...verificationSummary(cache.reports(), process.env),
    '',
  ].join('\n');
  process.stderr.write(`${summary}\n`);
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
      env: { VITEST_MAX_WORKERS: String(workers), [pathInventoryVariable]: pathInventory(root) },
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
    // Loaded on demand: the analysis loads TypeScript, which the other commands never need.
    case 'groups': return (await import('../test-groups/write.ts')).writeTestGroups(root);
    default: throw new Error('Usage: check:ci <plan|run|weights|groups>');
  }
}

main().then((status) => {
  process.exitCode = status;
}, (error: unknown) => {
  process.stderr.write(`check:ci: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
