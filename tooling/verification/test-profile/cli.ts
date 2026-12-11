import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus, loadavg, tmpdir, totalmem } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { gateVitestMaxWorkers } from '@daoyuan/config/testing/vitest-budget';
import type { VitestProfile } from '@daoyuan/config/testing/vitest-profile-reporter';
import { summarize, type PlaywrightReport, type RunEvidence, type TurboSummary } from './summary.ts';

const usage = `Usage: pnpm -s profile:tests [--label <name>] [--runs <n>] [--cold] <mode> -- <arguments...>

Modes:
  vitest      Runs any command, e.g. pnpm --filter @daoyuan/schema test:unit; every
              Vitest run it starts writes per-module and per-case timings.
  turbo       Runs turbo run <arguments> --summarize: task durations and cache status,
              plus the Vitest timings of the tasks that miss the cache.
  playwright  Runs playwright test <arguments> with the JSON reporter: first-attempt
              outcomes apart from retries. Set DAOYUAN_BROWSER_RETRIES=1 to retry as
              pre-push does.

Options:
  --label <name>  Names the report directory.
  --runs <n>      Repeats the command; timings are reported as medians.
  --cold          Starts each run with an empty temporary directory (the PGlite
                  snapshot cache) and passes --force to Turbo.

Reports go to .daoyuan/test-profiles/<time>-<label>/, which Git ignores.`;

const root = fileURLToPath(new URL('../../../', import.meta.url));
const modes = ['vitest', 'turbo', 'playwright'] as const;
type Mode = (typeof modes)[number];

type ProcessSample = Readonly<{ rssMiB: number; processes: number; nodeProcesses: number }>;

/** The child's process tree as `ps` sees it: resident memory and process counts. */
async function sampleTree(pid: number): Promise<ProcessSample> {
  const { stdout } = await promisify(execFile)('ps', ['-A', '-o', 'pid=,ppid=,rss=,comm=']);
  const children = new Map<number, Array<{ pid: number; rss: number; command: string }>>();
  for (const line of stdout.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/u.exec(line);
    if (!match) continue;
    const [, child, parent, rss, command] = match;
    children.set(Number(parent), [...children.get(Number(parent)) ?? [], { pid: Number(child), rss: Number(rss), command: command! }]);
  }
  let rssKiB = 0;
  let processes = 0;
  let nodeProcesses = 0;
  const pending = [pid];
  while (pending.length > 0) {
    for (const child of children.get(pending.pop()!) ?? []) {
      rssKiB += child.rss;
      processes += 1;
      if (path.basename(child.command) === 'node') nodeProcesses += 1;
      pending.push(child.pid);
    }
  }
  return { rssMiB: Math.round(rssKiB / 1024), processes, nodeProcesses };
}

/** Runs `command` with inherited output, sampling its process tree every half second. */
async function runSampled(command: readonly string[], cwd: string, env: NodeJS.ProcessEnv) {
  const started = performance.now();
  const child = spawn(command[0]!, command.slice(1), { cwd, env, stdio: 'inherit' });
  const peak = { rssMiB: 0, processes: 0, nodeProcesses: 0 };
  const sample = async () => {
    if (child.pid === undefined || child.exitCode !== null) return;
    // A sample taken while the tree exits can fail; the next one replaces it.
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A missed sample only lowers the observed peak.
    const current = await sampleTree(child.pid).catch(() => undefined);
    if (!current) return;
    peak.rssMiB = Math.max(peak.rssMiB, current.rssMiB);
    peak.processes = Math.max(peak.processes, current.processes);
    peak.nodeProcesses = Math.max(peak.nodeProcesses, current.nodeProcesses);
  };
  const timer = setInterval(() => void sample(), 500);
  const forward = (signal: NodeJS.Signals) => child.kill(signal);
  process.on('SIGINT', forward);
  process.on('SIGTERM', forward);
  const exitCode = await new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve(code ?? (signal ? 128 : 1)));
  }).finally(() => {
    clearInterval(timer);
    process.off('SIGINT', forward);
    process.off('SIGTERM', forward);
  });
  return { exitCode, wallMs: Math.round(performance.now() - started), peak };
}

function readJson<T>(file: string): T | undefined {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as T : undefined;
}

/** The newest Turbo run summary written since `since`. */
function turboSummary(since: number): string | undefined {
  const directory = path.join(root, '.turbo/runs');
  if (!existsSync(directory)) return undefined;
  return readdirSync(directory)
    .filter((name) => name.endsWith('.json'))
    .map((name) => path.join(directory, name))
    .filter((file) => statSync(file).mtimeMs >= since)
    .sort((left, right) => statSync(right).mtimeMs - statSync(left).mtimeMs)[0];
}

function git(...arguments_: string[]): string {
  return execFileSync('git', arguments_, { cwd: root, encoding: 'utf8' }).trim();
}

async function main(): Promise<number> {
  // Options precede the mode; everything after it, past an optional `--`, is the command's.
  const argv = process.argv.slice(2);
  const modeIndex = argv.findIndex((argument, index) => (modes as readonly string[]).includes(argument)
    && !['--label', '--runs'].includes(argv[index - 1] ?? ''));
  const { values } = parseArgs({
    args: modeIndex === -1 ? argv : argv.slice(0, modeIndex),
    options: {
      label: { type: 'string', default: 'profile' },
      runs: { type: 'string', default: '1' },
      cold: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const mode = argv[modeIndex] as Mode | undefined;
  const arguments_ = modeIndex === -1 ? [] : argv.slice(argv[modeIndex + 1] === '--' ? modeIndex + 2 : modeIndex + 1);
  const runs = Number(values.runs);
  if (values.help || mode === undefined || arguments_.length === 0 || !Number.isInteger(runs) || runs < 1) {
    process.stderr.write(`${usage}\n`);
    return values.help ? 0 : 2;
  }
  const label = values.label.replaceAll(/[^A-Za-z0-9._-]+/gu, '-');
  const directory = path.join(root, '.daoyuan/test-profiles', `${new Date().toISOString().replaceAll(/[:.]/gu, '-')}-${label}`);
  mkdirSync(directory, { recursive: true });

  const pgliteCache = path.join(tmpdir(), 'daoyuan-pglite-cache');
  const metadata = {
    label,
    mode,
    arguments: arguments_,
    cold: values.cold,
    commit: git('rev-parse', 'HEAD'),
    dirty: git('status', '--porcelain').length > 0,
    node: process.version,
    platform: `${process.platform} ${process.arch}`,
    cpus: cpus().length,
    availableParallelism: availableParallelism(),
    totalMemoryMiB: Math.round(totalmem() / 1024 / 1024),
    loadAverageAtStart: loadavg(),
    environment: Object.fromEntries(['CI', 'DAOYUAN_BROWSER_RETRIES', 'DAOYUAN_CHECK_TEST_CONCURRENCY', 'VITEST_MAX_WORKERS']
      .map((name) => [name, process.env[name] ?? null])),
    gateVitestMaxWorkers: gateVitestMaxWorkers(),
    pgliteSnapshotsAtStart: values.cold || !existsSync(pgliteCache) ? 0 : readdirSync(pgliteCache).length,
  };

  const evidence: RunEvidence[] = [];
  for (let run = 1; run <= runs; run += 1) {
    const runDirectory = path.join(directory, `run-${run}`);
    const vitestDirectory = path.join(runDirectory, 'vitest');
    mkdirSync(vitestDirectory, { recursive: true });
    const playwrightReport = path.join(runDirectory, 'playwright.json');
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DAOYUAN_TEST_PROFILE_DIR: vitestDirectory,
      ...(values.cold ? { TMPDIR: mkdtempSync(path.join(tmpdir(), 'daoyuan-test-profile-')) } : {}),
      ...(mode === 'playwright' ? { PLAYWRIGHT_JSON_OUTPUT_FILE: playwrightReport } : {}),
    };
    const command = mode === 'turbo'
      ? [path.join(root, 'node_modules/.bin/turbo'), 'run', ...arguments_, '--summarize', ...(values.cold ? ['--force'] : [])]
      : mode === 'playwright'
        ? [path.join(root, 'node_modules/.bin/playwright'), 'test', ...arguments_, '--reporter=list,json']
        : arguments_;
    const started = Date.now();
    process.stderr.write(`[profile] run ${run}/${runs}: ${command.join(' ')}\n`);
    const result = await runSampled(command, process.cwd(), env);
    const summaryFile = mode === 'turbo' ? turboSummary(started) : undefined;
    const turbo = summaryFile ? readJson<TurboSummary>(summaryFile) : undefined;
    if (turbo) writeFileSync(path.join(runDirectory, 'turbo-summary.json'), `${JSON.stringify(turbo, null, 2)}\n`);
    evidence.push({
      wallMs: result.wallMs,
      exitCode: result.exitCode,
      peakRssMiB: result.peak.rssMiB,
      peakProcesses: result.peak.processes,
      peakNodeProcesses: result.peak.nodeProcesses,
      vitest: readdirSync(vitestDirectory)
        .filter((name) => name.endsWith('.vitest.json'))
        .map((name) => readJson<VitestProfile>(path.join(vitestDirectory, name))!),
      playwright: readJson<PlaywrightReport>(playwrightReport),
      turbo,
    });
  }

  const summary = summarize(evidence);
  writeFileSync(path.join(directory, 'profile.json'), `${JSON.stringify({
    ...metadata,
    loadAverageAtEnd: loadavg(),
    runs: evidence.map((run) => ({
      exitCode: run.exitCode,
      wallMs: run.wallMs,
      peakRssMiB: run.peakRssMiB,
      peakProcesses: run.peakProcesses,
      peakNodeProcesses: run.peakNodeProcesses,
      vitestRuns: run.vitest.length,
    })),
  }, null, 2)}\n`);
  writeFileSync(path.join(directory, 'summary.md'), summary);
  process.stdout.write(`\n${summary}\n[profile] ${path.relative(root, directory)}/summary.md\n`);
  return evidence.find((run) => run.exitCode !== 0)?.exitCode ?? 0;
}

process.exitCode = await main();
