import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus, loadavg, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { benchmarkResourceSummary, benchmarkRound, benchmarkSummary, type Round } from './benchmark-report.ts';

const { values } = parseArgs({
  options: {
    'base-dir': { type: 'string' },
    runs: { type: 'string', default: '3' },
    'data-node': { type: 'string', default: process.env.DAOYUAN_BENCHMARK_DATA_NODE ?? 'current' },
    'data-snapshot': { type: 'string' },
  },
});
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 3) throw new Error('Usage: pnpm benchmark [--base-dir <checkout>] [--runs <n ≥ 3>]');
const dataNode = values['data-node'];
if (dataNode !== 'production' && dataNode !== 'historical' && dataNode !== 'current') {
  throw new Error('Usage: --data-node production|historical|current');
}

function revision(name: Round['revision'], cwd: string) {
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  if (git('rev-parse', '--show-prefix')) throw new Error('Run benchmarks from each checkout root.');
  return { name, cwd, commit: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain').length > 0 };
}

const candidate = revision('candidate', process.cwd());
const base = values['base-dir'] ? revision('base', resolve(values['base-dir'])) : undefined;
function playwrightVersion(cwd: string): string {
  const manifest = readFileSync(join(cwd, 'node_modules/@playwright/test/package.json'), 'utf8');
  return z.object({ version: z.string() }).parse(JSON.parse(manifest)).version;
}

const compatible = base && existsSync(join(base.cwd, 'tooling/verification/test-profile/benchmark.ts'))
  && playwrightVersion(base.cwd) === playwrightVersion(candidate.cwd);
const revisions = compatible ? [base, candidate] : [candidate];
const comparison = compatible
  ? 'Same-machine comparison with alternating order.'
  : base ? 'Absolute samples only. The base lacks this benchmark or uses another Playwright version.' : 'Absolute samples only. No base supplied.';
const build = 'Wiki Preview bundle on local Wrangler and Registry production React fixture';
const host = {
  runner: process.env.RUNNER_ENVIRONMENT ?? (process.env.CI ? 'CI' : 'local'),
  platform: `${process.platform} ${process.arch}`, node: process.version, cpu: cpus()[0]?.model,
  cores: availableParallelism(), build,
};
const directory = join('.daoyuan/benchmarks', new Date().toISOString().replaceAll(/[:.]/gu, '-'));
mkdirSync(directory, { recursive: true });

function measure(cwd: string) {
  const scratch = mkdtempSync(join(tmpdir(), 'daoyuan-benchmark-'));
  try {
    const env = { ...process.env, DAOYUAN_BENCHMARK: 'true', DAOYUAN_BENCHMARK_DIR: scratch };
    const run = (...args: string[]) => execFileSync('pnpm', args, { cwd, env, stdio: 'inherit' });
    run('test:perf:wiki');
    run(
      '--filter', '@daoyuan/registry', 'exec', 'playwright', 'test', '--config', 'playwright.config.ts',
      '--project=chromium-performance', '--grep', '@performance-budget', '--no-deps', '--trace', 'off', '--workers=1', '--retries=0',
    );
    return benchmarkRound(readdirSync(scratch).map((file) => JSON.parse(readFileSync(join(scratch, file), 'utf8')) as unknown));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

const rounds: Round[] = [];
const metadata = {
  comparison, host, runs, unit: 'ms',
  data: { node: dataNode, snapshot: values['data-snapshot'] ?? null },
  revisions: (base ? [base, candidate] : [candidate]).map(({ name, commit, dirty }) => ({ name, commit, dirty })),
};
const save = (file: string, data: unknown) => writeFileSync(join(directory, file), JSON.stringify(data, null, 2));
save('environment.json', metadata);
for (let round = 0; round <= runs; round += 1) {
  for (const { name, cwd } of round % 2 ? [...revisions].reverse() : revisions) {
    const phase = round === 0 ? 'warmup' : `round-${round}`;
    process.stdout.write(`Benchmark ${name} ${phase}\n`);
    const loadBefore = loadavg();
    const sample = { revision: name, round, phase, loadBefore, ...measure(cwd), loadAfter: loadavg() };
    save(`${name}-${phase}.json`, sample);
    rounds.push(sample);
  }
}

const metrics = benchmarkSummary(rounds);
const resources = benchmarkResourceSummary(rounds);
save('summary.json', { metrics, resources });
const show = (stats: (typeof metrics)[number]['candidate']) =>
  `${stats.median.toFixed(1)} [${stats.min.toFixed(1)}–${stats.max.toFixed(1)}]`;
const showResource = (stats: (typeof resources)[number]['candidate']) =>
  `${stats.median.toFixed(1)} [${stats.min.toFixed(1)}–${stats.max.toFixed(1)}]`;
const summary = [
  '## Browser benchmarks', '', comparison, '',
  ...metadata.revisions.map(({ name, commit, dirty }) => `- ${name} \`${commit}\`${dirty ? ' (working tree changes)' : ''}`),
  `- data node: ${metadata.data.node}${metadata.data.snapshot ? `, snapshot ${metadata.data.snapshot}` : ''}`,
  `- ${host.runner}, ${host.platform}, ${host.cpu}, ${host.cores} CPUs, Chromium ${rounds[0]!.browserVersion}`,
  `- ${build}. One warmup per revision, then ${runs} rounds with fresh browser processes.`,
  '', 'Times in ms show the median [min–max] across rounds. Layout uses the median of four clicks per round, gallery interactions use peaks. Positive deltas indicate slower timings. A zero base median has no percentage change.',
  '', '| Metric | CPU slowdown | Candidate target | Base | Candidate | Change | Candidate rounds above target |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...metrics.map(({ suite, name, throttle, targetMs, base, candidate, deltaPercent }) =>
    `| ${suite}/${name} | ${throttle}× | ${targetMs} | ${base ? show(base) : '—'} | ${show(candidate)} | ${deltaPercent === null ? '—' : `${deltaPercent.toFixed(1)}%`} | ${candidate.aboveTarget}/${runs} |`),
  '',
  '### Browser resources', '',
  'CPU is Chromium main-thread TaskDuration. Heap values are renderer JavaScript heap samples and include the observed peak during the interaction. Values are medians across measured rounds.',
  '', '| Resource | Base | Candidate | Change |', '| --- | ---: | ---: | ---: |',
  ...resources.map(({ name, base, candidate, deltaPercent }) =>
    `| ${name} | ${base ? showResource(base) : '—'} | ${showResource(candidate)} | ${deltaPercent === null ? '—' : `${deltaPercent.toFixed(1)}%`} |`),
  '',
].join('\n');
writeFileSync(join(directory, 'summary.md'), summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
process.stdout.write(`${summary}\nReports in ${directory}\n`);
const over = metrics.filter(({ candidate }) => candidate.aboveTarget > 0);
if (over.length) {
  process.stderr.write(`${process.env.GITHUB_ACTIONS ? '::warning::' : ''}Browser timings exceeded targets in ${over.length} metrics. Review all samples in the benchmark report.\n`);
}
