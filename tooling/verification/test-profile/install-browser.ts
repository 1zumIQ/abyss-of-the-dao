import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus, loadavg, totalmem } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

type StageSample = Readonly<{ stage: string; at: number }>;
type InstallEvidence = Readonly<{
  browserVersion: string | null;
  codeCommit: string | null;
  dataNode: string;
  dataSnapshot: string | null;
  operationMs: number;
  stages: readonly StageSample[] | null;
  resources: Readonly<Record<string, unknown>>;
}>;

const root = resolve(new URL('../../../', import.meta.url).pathname);
const { values } = parseArgs({
  options: {
    runs: { type: 'string', default: '6' },
    node: { type: 'string', default: process.env.DAOYUAN_BENCHMARK_NODE ?? 'current' },
    'output-dir': { type: 'string' },
  },
});
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 1) throw new Error('Usage: pnpm benchmark:install [--runs <n ≥ 1>] [--node <name>]');
if (!process.env.OPENING_TAVERN_FIXTURE || !process.env.SCRIPT_INSTALL_FIXTURE) {
  throw new Error('Set OPENING_TAVERN_FIXTURE and SCRIPT_INSTALL_FIXTURE before running the install benchmark.');
}

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

function findEvidence(directory: string): string {
  const pending = [directory];
  while (pending.length > 0) {
    const current = pending.pop()!;
    for (const name of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, name.name);
      if (name.isDirectory()) pending.push(path);
      else if (name.name === 'native-install-resources.json') return path;
    }
  }
  throw new Error(`Benchmark did not emit native-install-resources.json in ${directory}`);
}

function numberValue(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error('Invalid benchmark number');
  return value;
}

function stageAt(stages: readonly StageSample[], stage: string): number | undefined {
  return stages.find((item) => item.stage === stage)?.at;
}

function duration(stages: readonly StageSample[], start: string, end: string): number | null {
  const from = stageAt(stages, start);
  const to = stageAt(stages, end);
  return from === undefined || to === undefined || to < from ? null : to - from;
}

function stageDurations(evidence: InstallEvidence) {
  const stages = evidence.stages ?? [];
  return {
    capture: duration(stages, 'apply-start', 'capture-end'),
    controllerVerify: duration(stages, 'controller-verify-start', 'controller-verify-end'),
    nativeWrite: duration(stages, 'native-write-start', 'native-write-end'),
    readback: duration(stages, 'readback-start', 'readback-end'),
    terminal: duration(stages, 'readback-end', 'terminal'),
    snapshotDecode: duration(stages, 'terminal', 'snapshot-decode-end'),
    operation: evidence.operationMs,
  };
}

function median(values_: readonly number[]): number {
  const values = [...values_].sort((left, right) => left - right);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 === 1 ? values[middle]! : (values[middle - 1]! + values[middle]!) / 2;
}

function format(values_: readonly number[]): string {
  const values = [...values_];
  return `${median(values).toFixed(1)} [${Math.min(...values).toFixed(1)}–${Math.max(...values).toFixed(1)}]`;
}

const timestamp = new Date().toISOString().replaceAll(/[:.]/gu, '-');
const directory = resolve(values['output-dir'] ?? join(root, '.daoyuan/benchmarks', `install-${timestamp}-${values.node}`));
mkdirSync(directory, { recursive: true });
const commit = git('rev-parse', 'HEAD');
const evidence: InstallEvidence[] = [];

for (let run = 1; run <= runs; run += 1) {
  const output = join(directory, `run-${run}`);
  mkdirSync(output, { recursive: true });
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DAOYUAN_BENCHMARK: 'true',
    DAOYUAN_BENCHMARK_NODE: values.node,
    DAOYUAN_BENCHMARK_CURRENT_COMMIT: commit,
    DAOYUAN_BENCHMARK_DATA_NODE: process.env.DAOYUAN_BENCHMARK_DATA_NODE ?? values.node,
    INSTALL_E2E_OUTPUT: output,
  };
  process.stdout.write(`[install benchmark] run ${run}/${runs}, fresh Chromium\n`);
  execFileSync('pnpm', [
    '--filter', '@daoyuan/tavern-runtime', 'test:e2e:install', 'install-scripts',
    '--grep', 'native Tavern Helper installs, switches, upgrades, restores and removes package scripts',
    '--max-failures=1',
  ], { cwd: root, env, stdio: 'inherit' });
  const file = findEvidence(output);
  const sample = JSON.parse(readFileSync(file, 'utf8')) as InstallEvidence;
  evidence.push(sample);
  writeFileSync(join(directory, `run-${run}.json`), `${JSON.stringify(sample, null, 2)}\n`);
}

const stages = ['capture', 'controllerVerify', 'nativeWrite', 'readback', 'terminal', 'snapshotDecode', 'operation'] as const;
const stageSummary = stages.map((stage) => {
  const values_ = evidence.map((sample) => stageDurations(sample)[stage]).filter((value): value is number => value !== null);
  return { stage, values: values_ };
});
const resource = (name: string) => evidence.map((sample) => numberValue(sample.resources[name]));
const resourceMiB = (name: string) => resource(name).map((value) => value / 1024 / 1024);
const rssEvidence = evidence.filter((sample) => sample.resources.rendererRssSupported === true);
const rssResourceMiB = (name: string) => rssEvidence.map((sample) => numberValue(sample.resources[name]) / 1024 / 1024);
const rssIntervals = rssEvidence.map((sample) => numberValue(sample.resources.rendererRssSamplingIntervalMs)).filter((value) => value > 0);
const formatOptional = (values_: readonly number[]) => values_.length ? format(values_) : 'unavailable';
const metadata = {
  benchmark: 'browser-tavern-install',
  protocol: '#1308',
  node: values.node,
  commit,
  dirty: git('status', '--porcelain').length > 0,
  runs,
  freshChromiumPerRun: true,
  platform: `${process.platform} ${process.arch}`,
  cpu: cpus()[0]?.model ?? null,
  availableParallelism: availableParallelism(),
  totalMemoryMiB: Math.round(totalmem() / 1024 / 1024),
  loadAverageAtStart: loadavg(),
  dataNode: process.env.DAOYUAN_BENCHMARK_DATA_NODE ?? values.node,
  dataSnapshot: process.env.DAOYUAN_BENCHMARK_DATA_SNAPSHOT ?? null,
  coverage: {
    measured: ['capture', 'controller-verify', 'native-write', 'readback', 'terminal', 'snapshot-decode', 'renderer-rss', 'renderer-js-heap-peak', 'renderer-cpu', 'long-task'],
    pending: ['download', 'release-document-read', 'sha256', 'signature-verification', 'worker-import', 'chat-refresh'],
    reason: 'The persisted native fixture enters after the Worker plan and artifact transfer. Pending stages require the Workshop UI transport fixture.',
  },
};
const summary = [
  '# Browser Tavern install benchmark', '',
  `- node: ${metadata.node}`, `- commit: \`${metadata.commit}\``,
  `- Chromium runs: ${metadata.runs} fresh processes`,
  `- platform: ${metadata.platform}`, `- data node: ${metadata.dataNode}`,
  '',
  '| Stage | Median [min–max] ms | Samples |', '| --- | ---: | ---: |',
  ...stageSummary.map(({ stage, values: values_ }) => `| ${stage} | ${values_.length ? format(values_) : 'unavailable'} | ${values_.length}/${runs} |`),
  '',
  '| Renderer resource | Median [min–max] |', '| --- | ---: |',
  `| renderer peak RSS MiB | ${formatOptional(rssResourceMiB('rendererRssPeakBytes'))} |`,
  `| renderer end RSS MiB | ${formatOptional(rssResourceMiB('rendererRssBytes'))} |`,
  `| renderer RSS sample interval ms | ${formatOptional(rssIntervals)} |`,
  `| JS heap peak MiB | ${format(resourceMiB('heapPeakBytes'))} |`,
  `| Chromium TaskDuration ms | ${format(resource('cpuMs'))} |`,
  `| Long Task max ms | ${format(resource('longTaskMaxMs'))} |`,
  '',
  'The benchmark keeps stage peaks separate. It does not add verification and Worker import peaks.',
  'The persisted native fixture currently starts after browser download and Worker plan transport. Those pending stages remain explicit until a UI transport fixture is available.',
  '',
].join('\n');
writeFileSync(join(directory, 'environment.json'), `${JSON.stringify(metadata, null, 2)}\n`);
writeFileSync(join(directory, 'summary.md'), `${summary}\n`);
process.stdout.write(`${summary}\n[install benchmark] ${relative(root, directory)}\n`);
