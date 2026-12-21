import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus, loadavg, totalmem } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { browserResources, formatBenchmarkRange as format } from './benchmark-report.ts';

const sampleSchema = z.looseObject({
  operationMs: z.number().nonnegative(),
  stages: z.array(z.object({ stage: z.string(), at: z.number() })).nonempty(),
  resources: browserResources.required().extend({
    rendererRssBytes: z.number().nonnegative(),
    rendererRssPeakBytes: z.number().nonnegative(),
    rendererRssSupported: z.boolean(),
    rendererRssSamples: z.number().int().nonnegative(),
    rendererRssSamplingIntervalMs: z.number().nonnegative(),
  }),
});
type InstallEvidence = z.infer<typeof sampleSchema>;
type StageSample = InstallEvidence['stages'][number];

const root = resolve(new URL('../../../', import.meta.url).pathname);
const { values, positionals: fixtureArgs } = parseArgs({
  allowPositionals: true,
  options: {
    runs: { type: 'string', default: '6' },
    node: { type: 'string', default: process.env.DAOYUAN_BENCHMARK_NODE ?? 'current' },
    'with-card-regexes': { type: 'boolean' },
    'output-dir': { type: 'string' },
  },
});
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 1) throw new Error('Expected a positive integer for --runs.');
const existing = process.env.OPENING_TAVERN_FIXTURE;
if (!process.env.SCRIPT_INSTALL_FIXTURE) throw new Error('Set SCRIPT_INSTALL_FIXTURE to a signed script fixture.');
if (!existing && !fixtureArgs.length) throw new Error('Pass Tavern fixture create flags after --, including --dependencies.');
if (existing && (runs !== 1 || fixtureArgs.length)) {
  throw new Error('Use an existing OPENING_TAVERN_FIXTURE only for --runs 1, or unset it and pass fixture create flags after --.');
}

function fixture(command: 'create' | 'stop', ...args: string[]) {
  return execFileSync('pnpm', ['-s', 'run', 'daoyuan', 'tavern', 'fixture', command, ...args], { cwd: root, encoding: 'utf8' });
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

function stageAt(stages: readonly StageSample[], stage: string): number | undefined {
  return stages.find((item) => item.stage === stage)?.at;
}

function duration(stages: readonly StageSample[], start: string, end: string): number {
  const from = stageAt(stages, start);
  const to = stageAt(stages, end);
  if (from === undefined || to === undefined || to < from) throw new Error(`Invalid benchmark interval ${start} to ${end}`);
  return to - from;
}

function stageDurations(evidence: InstallEvidence) {
  const stages = evidence.stages;
  return {
    capture: duration(stages, 'apply-start', 'capture-end'),
    previewAndHandoff: duration(stages, 'capture-end', 'controller-verify-start'),
    controllerVerify: duration(stages, 'controller-verify-start', 'controller-verify-end'),
    preWrite: duration(stages, 'controller-verify-end', 'native-write-start'),
    nativeWrite: duration(stages, 'native-write-start', 'native-write-end'),
    readback: duration(stages, 'readback-start', 'readback-end'),
    terminal: duration(stages, 'readback-end', 'terminal'),
    snapshotDecode: duration(stages, 'terminal', 'snapshot-decode-end'),
    pageTotal: duration(stages, 'apply-start', 'snapshot-decode-end'),
    operation: evidence.operationMs,
  };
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
    DAOYUAN_BENCHMARK_CARD_REGEXES: String(values['with-card-regexes'] ?? false),
    DAOYUAN_BENCHMARK_NODE: values.node,
    DAOYUAN_BENCHMARK_CURRENT_COMMIT: commit,
    DAOYUAN_BENCHMARK_DATA_NODE: process.env.DAOYUAN_BENCHMARK_DATA_NODE ?? values.node,
    INSTALL_E2E_OUTPUT: output,
  };
  process.stdout.write(`[install benchmark] run ${run}/${runs}, fresh Chromium\n`);
  const manifest = existing || z.object({ artifactPath: z.string() }).parse(JSON.parse(fixture('create', ...fixtureArgs))).artifactPath;
  try {
    execFileSync('pnpm', [
      '--filter', '@daoyuan/tavern-runtime', 'test:e2e:install', 'install-scripts',
      '--grep', 'native Tavern Helper installs, switches, upgrades, restores and removes package scripts',
      '--trace', 'off', '--max-failures=1',
    ], { cwd: root, env: { ...env, OPENING_TAVERN_FIXTURE: manifest }, stdio: 'inherit' });
  } finally {
    if (!existing) fixture('stop', '--fixture', manifest);
  }
  const file = findEvidence(output);
  const sample = sampleSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  evidence.push(sample);
  writeFileSync(join(directory, `run-${run}.json`), `${JSON.stringify(sample, null, 2)}\n`);
}

const timings: Record<string, number>[] = evidence.map(stageDurations);
const stageSummary = Object.keys(timings[0]!).map(stage => ({
  stage, values: timings.map(sample => sample[stage]!),
}));
const resources = evidence.map(sample => sample.resources);
const rss = resources.filter(sample => sample.rendererRssSupported);
const rssIntervals = rss.map(sample => sample.rendererRssSamplingIntervalMs).filter(value => value > 0);
const mib = (bytes: number) => bytes / 1024 / 1024;
const formatOptional = (values_: readonly number[]) => values_.length ? format(values_) : 'unavailable';
const metadata = {
  benchmark: 'browser-tavern-install',
  protocol: '#1308',
  node: values.node,
  commit,
  dirty: git('status', '--porcelain').length > 0,
  runs,
  freshChromiumPerRun: true,
  freshTavernPerRun: !existing,
  withCardRegexes: values['with-card-regexes'] ?? false,
  trace: false,
  platform: `${process.platform} ${process.arch}`,
  cpu: cpus()[0]?.model ?? null,
  availableParallelism: availableParallelism(),
  totalMemoryMiB: Math.round(totalmem() / 1024 / 1024),
  loadAverageAtStart: loadavg(),
  dataNode: process.env.DAOYUAN_BENCHMARK_DATA_NODE ?? values.node,
  dataSnapshot: process.env.DAOYUAN_BENCHMARK_DATA_SNAPSHOT ?? null,
  coverage: {
    measured: [...stageSummary.map(({ stage }) => stage), 'renderer-rss', 'renderer-js-heap-peak', 'renderer-cpu', 'long-task'],
    pending: ['remote-download', 'workshop-ui', 'chat-refresh-completion'],
    reason: 'The Preview Worker imports the snapshot and resolves local signed bytes. Chat refresh is scheduled but not awaited.',
  },
};
const summary = [
  '# Browser Tavern install benchmark', '',
  `- node: ${metadata.node}`, `- commit: \`${metadata.commit}\``,
  `- Chromium runs: ${metadata.runs} fresh processes`,
  `- platform: ${metadata.platform}`, `- data node: ${metadata.dataNode}`,
  '',
  '| Stage | Median [min–max] ms | Samples |', '| --- | ---: | ---: |',
  ...stageSummary.map(({ stage, values: values_ }) => `| ${stage} | ${format(values_)} | ${values_.length}/${runs} |`),
  '',
  '| Renderer resource | Median [min–max] |', '| --- | ---: |',
  `| renderer peak RSS MiB | ${formatOptional(rss.map(sample => mib(sample.rendererRssPeakBytes)))} |`,
  `| renderer end RSS MiB | ${formatOptional(rss.map(sample => mib(sample.rendererRssBytes)))} |`,
  `| renderer RSS sample interval ms | ${formatOptional(rssIntervals)} |`,
  `| JS heap peak MiB | ${format(resources.map(sample => mib(sample.heapPeakBytes)))} |`,
  `| Chromium TaskDuration ms | ${format(resources.map(sample => sample.cpuMs))} |`,
  `| Long Task total ms | ${format(resources.map(sample => sample.longTaskTotalMs))} |`,
  `| Long Task max ms | ${format(resources.map(sample => sample.longTaskMaxMs))} |`,
  '',
  'Page total ends after snapshot decode. Operation includes test transport and probe shutdown.',
  metadata.coverage.reason,
  '',
].join('\n');
writeFileSync(join(directory, 'environment.json'), `${JSON.stringify(metadata, null, 2)}\n`);
writeFileSync(join(directory, 'summary.md'), `${summary}\n`);
process.stdout.write(`${summary}\n[install benchmark] ${relative(root, directory)}\n`);
