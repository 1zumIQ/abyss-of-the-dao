import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import type { VitestProfile } from '@daoyuan/config/testing/vitest-profile-reporter';

import { benchmarkResourceSummary, benchmarkRound, benchmarkSummary } from '../test-profile/benchmark-report.ts';
import { measureAttempt } from '../test-profile/ci-runs.ts';
import { summarize, type RunEvidence } from '../test-profile/summary.ts';

const resources = { exitCode: 0, peakRssMiB: 512, peakProcesses: 6, peakNodeProcesses: 4, playwright: undefined, turbo: undefined };

it.each([
  [false, 'ubuntu-24.04', 0],
  [true, 'ubuntu-24.04', null],
  [false, 'custom-large', null],
] as const)('measures runner time and estimates only known rates for private=%s on %s', (isPrivate, label, estimatedUsd) => {
  const start = '2026-12-15T00:00:00Z';
  const run = {
    id: 1, event: 'push', head_sha: 'head', created_at: start, run_started_at: start,
    run_attempt: 1, conclusion: 'success', repository: { private: isPrivate },
  };
  const summary = measureAttempt(run, [{
    name: 'Auth', created_at: start, started_at: start, completed_at: '2026-12-15T00:01:00Z',
    conclusion: 'success', runner_name: 'GitHub Actions 123', labels: [label], steps: [],
  }]);
  expect(summary).toMatchObject({ runnerSeconds: 60, estimatedUsd, jobs: [{ estimatedUsd }] });
});

it('charges overlapping and cancelled work by runner size while timing a retry from its own start', () => {
  const at = (second: number) => new Date(second * 1000).toISOString();
  const run = {
    id: 1, event: 'pull_request', head_sha: 'head', created_at: at(0),
    run_started_at: at(100), run_attempt: 2, conclusion: 'cancelled',
  };
  const job = {
    name: 'Auth', created_at: at(100), started_at: at(110), completed_at: at(170), conclusion: 'success',
    runner_name: 'jog-small', labels: ['jog'],
    steps: [
      { name: 'Install Playwright browsers', started_at: at(110), completed_at: at(130), conclusion: 'success' },
      { name: 'Run Auth', started_at: at(130), completed_at: at(170), conclusion: 'success' },
    ],
  };
  const summary = measureAttempt(run, [
    job,
    { ...job, runner_name: 'jog-large', labels: ['jog-4vcpu'], conclusion: 'cancelled', completed_at: at(140), steps: [] },
    { ...job, runner_name: null, conclusion: 'skipped', completed_at: at(180), steps: [] },
  ]);
  expect(summary).toMatchObject({
    elapsedSeconds: 170, attemptSeconds: 70, maxQueueSeconds: 10, runnerSeconds: 90,
    setupSeconds: 20, executionSeconds: 40, estimatedUsd: 0.0024,
  });
});

describe('browser benchmark evidence', () => {
  const report = (suite: string, names: string[]) => ({
    suite, browserVersion: '148.0.1',
    metrics: names.map((name) => ({ name, value: 0, targetMs: 50, unit: 'ms', throttle: 4 })),
  });
  const reports = [
    report('wiki-portrait-layout', Array.from({ length: 4 }, () => ['first-layout-frame', 'longest-frame', 'longest-task']).flat()),
    report('wiki-presented-portrait', ['first-presented-frame-gap', 'returning-frame-gap', 'warm-first-target', 'warm-stable', 'warm-frame-gap']),
    report('wiki-gallery-reorder', ['sort-long-task', 'filter-long-task', 'scroll-frame-gap']),
    report('registry-directory', ['sort-latest-long-task', 'sort-random-long-task', 'filter-toggle-long-task', 'scroll-frame-gap']),
  ];

  it('rejects a missing suite, a lost click and invalid timing data', () => {
    expect(() => benchmarkRound(reports.slice(1))).toThrow(RangeError);
    const [layout, ...rest] = reports;
    expect(() => benchmarkRound([{ ...layout, metrics: layout!.metrics.slice(1) }, ...rest])).toThrow(RangeError);
    expect(() => benchmarkRound([{ ...layout, metrics: layout!.metrics.map((metric) => ({ ...metric, value: null })) }, ...rest])).toThrow(ZodError);
  });

  it('compares medians without warmups and counts overruns against each revision’s own target', () => {
    const rounds = (revision: 'base' | 'candidate', targetMs: number, values: number[]) => values.map((value, round) => {
      const data = structuredClone(reports);
      data[2]!.metrics[0]!.targetMs = targetMs;
      data[2]!.metrics.push({ ...data[2]!.metrics[0]!, value });
      return { revision, round, ...benchmarkRound(data) };
    });
    const candidate = rounds('candidate', 50, [700, 60, 10, 150]);
    const base = rounds('base', 100, [200, 50, 25, 80]);
    const results = benchmarkSummary([...base, ...candidate]);
    const sort = results.find(({ suite, name }) => suite === 'wiki-gallery-reorder' && name === 'sort-long-task')!;
    expect(sort.targetMs).toBe(50);
    expect(sort.base?.aboveTarget).toBe(0);
    expect(sort.candidate).toEqual({ median: 60, min: 10, max: 150, aboveTarget: 2 });
    expect(sort.deltaPercent).toBe(20);
    expect(benchmarkSummary(candidate).every((metric) => metric.deltaPercent === null)).toBe(true);
  });

  it('rejects target drift within a revision and CPU throttle changes across revisions', () => {
    const candidate = { revision: 'candidate' as const, round: 1, ...benchmarkRound(reports) };
    const next = { ...candidate, round: 2, ...benchmarkRound(reports) };
    next.metrics[0]!.targetMs += 1;
    expect(() => benchmarkSummary([candidate, next])).toThrow(Error);
    next.metrics[0]!.throttle += 1;
    expect(() => benchmarkSummary([candidate, { ...next, revision: 'base' }])).toThrow(Error);
  });

  it('aggregates browser CPU and heap peaks without weighting suites by interaction count', () => {
    const withResources = (revision: 'base' | 'candidate', round: number, value: number) => {
      const data = structuredClone(reports).map((item) => ({
        ...item,
        resources: {
          cpuMs: value,
          elapsedMs: value + 1,
          heapUsedBytes: value * 10,
          heapPeakBytes: value * 20,
          heapTotalBytes: value * 30,
          totalMemoryBytes: value * 40,
          totalMemoryPeakBytes: value * 50,
          totalMemorySupported: true,
          domNodes: value * 2,
          domNodesPeak: value * 3,
          documents: value,
          documentsPeak: value + 1,
          jsEventListeners: value * 4,
          jsEventListenersPeak: value * 5,
          longTaskCount: value,
          longTaskTotalMs: value * 6,
          longTaskMaxMs: value * 7,
        },
      }));
      return { revision, round, ...benchmarkRound(data) };
    };
    const summary = benchmarkResourceSummary([
      withResources('base', 1, 10), withResources('base', 2, 20),
      withResources('candidate', 1, 30), withResources('candidate', 2, 40),
    ]);
    expect(summary.find(({ name }) => name === 'cpuMs')).toMatchObject({
      base: { median: 60 }, candidate: { median: 140 }, deltaPercent: 133.33333333333334,
    });
    expect(summary.find(({ name }) => name === 'heapPeakBytes')?.candidate.median).toBe(700);
    expect(summary.find(({ name }) => name === 'totalMemoryPeakBytes')?.candidate.median).toBe(1_750);
    expect(summary.find(({ name }) => name === 'longTaskMaxMs')?.candidate.median).toBe(245);
  });
});

function vitestRun(collect: number, tests: number): VitestProfile {
  return {
    root: 'packages/example',
    reason: 'passed',
    pid: 1,
    cpus: 8,
    availableParallelism: 8,
    vitestMaxWorkers: '2',
    wallMs: 1_000,
    projects: [{ name: '', pool: 'forks', maxWorkers: 2, isolate: true }],
    modules: [
      {
        file: 'packages/example/src/slow.test.ts',
        project: '',
        state: 'passed',
        concurrencyId: 2,
        environmentSetup: 0,
        prepare: 100,
        setup: 100,
        collect,
        tests,
        cases: [{ name: 'slow case', state: 'passed', duration: tests, retryCount: 1, flaky: true }],
      },
      {
        file: 'packages/example/src/fast.test.ts',
        project: '',
        state: 'passed',
        concurrencyId: 1,
        environmentSetup: 0,
        prepare: 0,
        setup: 0,
        collect: 100,
        tests: 100,
        cases: [{ name: 'fast case', state: 'passed', duration: 100, retryCount: 0, flaky: false }],
      },
    ],
    unhandledErrors: 0,
  };
}

describe('test profile summary', () => {
  it('ranks Vitest modules by their median over the runs and splits initialization from tests', () => {
    const runs: RunEvidence[] = [800, 1_800, 1_000].map((collect, index) => ({
      ...resources,
      wallMs: 2_000 + index,
      vitest: [vitestRun(collect, 2_000)],
    }));
    const summary = summarize(runs);

    expect(summary).toContain('| 1 | packages/example | 1.0 | root: forks 2 | 2 | 2 |');
    // Median init 100 + 100 + 1,000; tests 2,000; spread from collect 800 to 1,800.
    expect(summary).toContain('| packages/example/src/slow.test.ts [packages/example] | 3 | 3.2 | 1.2 | 1.0 | 0.0 | 2.0 | 1.0 |');
    expect(summary.indexOf('slow.test.ts [')).toBeLessThan(summary.indexOf('fast.test.ts ['));
    // (1,200 + 100) of (1,200 + 100 + 2,000 + 100) module-milliseconds.
    expect(summary).toContain('Initialization (environment, prepare, setup, collect) is 38% of 3.4 module-seconds over 2 modules.');
    expect(summary).toContain('retried: 3 (passed on a retry: 3)');
  });

  it('reports first-attempt Playwright failures apart from retries that passed', () => {
    const summary = summarize([{
      ...resources,
      wallMs: 9_000,
      vitest: [],
      playwright: {
        config: { workers: 1 },
        suites: [{
          suites: [{
            specs: [
              { title: 'paints', file: 'paint.spec.ts', line: 3, tests: [{ projectName: 'chromium-mobile-performance', status: 'flaky', results: [
                { retry: 0, status: 'failed', duration: 4_000 },
                { retry: 1, status: 'passed', duration: 3_000 },
              ] }] },
              { title: 'routes', file: 'route.spec.ts', line: 9, tests: [{ projectName: 'chromium-mobile', status: 'expected', results: [
                { retry: 0, status: 'passed', duration: 1_000 },
              ] }] },
            ],
          }],
        }],
      },
    }]);

    expect(summary).toContain('Configured workers: 1. Projects: chromium-mobile-performance (1), chromium-mobile (1).');
    expect(summary).toContain('Tests: 2; failed on the first attempt: 1; passed on a retry: 1; failed every attempt: 0; retry time: 3.0 s.');
    expect(summary).toContain('- first attempt failed, final flaky: [chromium-mobile-performance] paint.spec.ts:3 paints');
  });

  it('counts Turbo cache hits and ranks the tasks that ran', () => {
    const summary = summarize([{
      ...resources,
      wallMs: 5_000,
      vitest: [],
      turbo: { tasks: [
        { taskId: '@daoyuan/a#test:unit', cache: { status: 'HIT' }, execution: { startTime: 0, endTime: 10, exitCode: 0 } },
        { taskId: '@daoyuan/b#test:unit', cache: { status: 'MISS' }, execution: { startTime: 0, endTime: 4_000, exitCode: 0 } },
      ] },
    }]);

    expect(summary).toContain('Tasks: 2; cache hits: 1; misses: 1.');
    expect(summary.indexOf('@daoyuan/b#test:unit')).toBeLessThan(summary.indexOf('@daoyuan/a#test:unit'));
  });
});
