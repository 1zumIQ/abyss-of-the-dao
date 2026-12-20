import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus, loadavg, totalmem } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

type PhaseSample = Readonly<{
  phase: string;
  wallMs: number;
  cpuMs: number;
  rssPeakRiseMiB: number;
  heapEndMiB: number;
  retainedMiB: number;
  rssSamples: number;
}>;
type SaveSample = Readonly<{
  scale: string;
  seed: number;
  hostUtf16Units: Readonly<Record<string, number>>;
  settingsResponseBytes: number;
  resultSnapshotBytes: number;
  phases: readonly PhaseSample[];
}>;

const usage = 'Usage: pnpm benchmark:tavern-save [--runs <n ≥ 1>] [--scale production|small] [--node <name>] '
  + '[--profile <phase,…>] [--output-dir <path>]';
const root = resolve(new URL('../../../', import.meta.url).pathname);
const { values } = parseArgs({
  options: {
    runs: { type: 'string', default: '6' },
    scale: { type: 'string', default: 'production' },
    node: { type: 'string', default: process.env.DAOYUAN_BENCHMARK_NODE ?? 'current' },
    profile: { type: 'string', default: '' },
    'output-dir': { type: 'string' },
  },
});
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 1) throw new Error(usage);
if (values.scale !== 'production' && values.scale !== 'small') throw new Error(usage);

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

function median(values_: readonly number[]): number {
  const sorted = [...values_].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function format(values_: readonly number[]): string {
  return `${median(values_).toFixed(1)} [${Math.min(...values_).toFixed(1)}–${Math.max(...values_).toFixed(1)}]`;
}

const timestamp = new Date().toISOString().replaceAll(/[:.]/gu, '-');
const directory = resolve(values['output-dir']
  ?? join(root, '.daoyuan/benchmarks', `tavern-save-${timestamp}-${values.node}-${values.scale}`));
mkdirSync(directory, { recursive: true });
const commit = git('rev-parse', 'HEAD');
const samples: SaveSample[] = [];

for (let run = 1; run <= runs; run += 1) {
  const file = join(directory, `run-${run}.json`);
  process.stdout.write(`[tavern save benchmark] run ${run}/${runs}, fresh Node process, ${values.scale} host\n`);
  execFileSync('pnpm', [
    '--filter', '@daoyuan/tavern-runtime', 'exec', 'vitest', 'run', '--config', 'testing/performance/vitest.config.ts',
  ], {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      DAOYUAN_BENCHMARK: 'true',
      DAOYUAN_BENCHMARK_OUTPUT: file,
      DAOYUAN_BENCHMARK_SCALE: values.scale,
      DAOYUAN_BENCHMARK_PROFILE_PHASES: values.profile,
    },
  });
  samples.push(JSON.parse(readFileSync(file, 'utf8')) as SaveSample);
}

const first = samples[0]!;
const phases = first.phases.map(({ phase }) => phase);
const metric = (phase: string, key: Exclude<keyof PhaseSample, 'phase'>) => samples.map((sample) => {
  const found = sample.phases.find((item) => item.phase === phase);
  if (!found) throw new Error(`Run is missing phase ${phase}`);
  return found[key];
});
const toMiB = (bytes: number) => Math.round((bytes / 1_048_576) * 10) / 10;
const metadata = {
  benchmark: 'tavern-save-large-host',
  protocol: '#1308',
  node: values.node,
  commit,
  dirty: git('status', '--porcelain').length > 0,
  runs,
  freshProcessPerRun: true,
  scale: values.scale,
  seed: first.seed,
  hostJsonMillionUtf16Units: Object.fromEntries(Object.entries(first.hostUtf16Units)
    .map(([name, units]) => [name, Math.round(units / 100_000) / 10])),
  settingsResponseMiB: toMiB(first.settingsResponseBytes),
  resultSnapshotMiB: toMiB(first.resultSnapshotBytes),
  profiledPhases: values.profile ? values.profile.split(',') : [],
  nodeVersion: process.version,
  platform: `${process.platform} ${process.arch}`,
  cpu: cpus()[0]?.model ?? null,
  availableParallelism: availableParallelism(),
  totalMemoryMiB: Math.round(totalmem() / 1024 / 1024),
  loadAverageAtStart: loadavg(),
  coverage: {
    measured: ['settings-read', ...phases.filter((phase) => phase !== 'settings-read')],
    environment: 'Node with jsdom, the real controller, owner bridge and adapter over the Tavern Helper host fixture',
    notMeasured: ['browser rendering', 'SillyTavern HTTP transport', 'native host writes', 'Worker plan materialization'],
  },
};
const summary = [
  `# Tavern Save benchmark (${metadata.scale} host)`, '',
  `- node: ${metadata.node}`, `- commit: \`${metadata.commit}\`${metadata.dirty ? ' (dirty tree)' : ''}`,
  `- runs: ${runs} fresh Node processes, scale \`${metadata.scale}\`, seed ${metadata.seed}`,
  `- platform: ${metadata.platform}, ${metadata.cpu ?? 'unknown CPU'}, Node ${metadata.nodeVersion}`,
  `- host JSON (million UTF-16 units): ${Object.entries(metadata.hostJsonMillionUtf16Units).map(([name, value]) => `${name} ${value}`).join(', ')}`,
  `- settings response ${metadata.settingsResponseMiB} MiB, result snapshot ${metadata.resultSnapshotMiB} MiB`,
  '',
  '| Phase | Wall ms | CPU ms | Peak RSS rise MiB | Heap at end MiB | Retained MiB |',
  '| --- | ---: | ---: | ---: | ---: | ---: |',
  ...phases.map((phase) => `| ${phase} | ${format(metric(phase, 'wallMs'))} | ${format(metric(phase, 'cpuMs'))} | `
    + `${format(metric(phase, 'rssPeakRiseMiB'))} | ${format(metric(phase, 'heapEndMiB'))} | ${format(metric(phase, 'retainedMiB'))} |`),
  '',
  'Values are median [min–max] across runs. Each phase starts after two forced collections; peaks are per phase and never added together.',
  'Peak RSS comes from a 1 ms sampler thread. This is a local Node measurement of the controller path, not a browser or CI gate.',
  '',
].join('\n');
writeFileSync(join(directory, 'environment.json'), `${JSON.stringify(metadata, null, 2)}\n`);
writeFileSync(join(directory, 'summary.md'), `${summary}\n`);
process.stdout.write(`${summary}\n[tavern save benchmark] ${relative(root, directory)}\n`);
