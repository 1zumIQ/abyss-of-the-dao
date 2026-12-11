import type { VitestProfile } from '@daoyuan/config/testing/vitest-profile-reporter';

/** One Turbo task from `turbo run --summarize`, as `.turbo/runs/<id>.json` records it. */
type TurboSummaryTask = Readonly<{
  taskId: string;
  cache?: Readonly<{ status?: string }>;
  execution?: Readonly<{ startTime?: number; endTime?: number; exitCode?: number | null }>;
}>;
export type TurboSummary = Readonly<{ tasks?: readonly TurboSummaryTask[] }>;

/** A Playwright JSON report, reduced to what the profile reads. */
type PlaywrightResult = Readonly<{ retry: number; status: string; duration: number }>;
type PlaywrightTest = Readonly<{ projectName: string; status: string; results: readonly PlaywrightResult[] }>;
type PlaywrightSpec = Readonly<{ title: string; file: string; line: number; tests: readonly PlaywrightTest[] }>;
type PlaywrightSuite = Readonly<{ specs?: readonly PlaywrightSpec[]; suites?: readonly PlaywrightSuite[] }>;
export type PlaywrightReport = Readonly<{
  config?: Readonly<{ workers?: number }>;
  suites?: readonly PlaywrightSuite[];
}>;

/** What one profiled run of the command left behind. */
export type RunEvidence = Readonly<{
  wallMs: number;
  exitCode: number;
  peakRssMiB: number;
  peakProcesses: number;
  peakNodeProcesses: number;
  vitest: readonly VitestProfile[];
  playwright: PlaywrightReport | undefined;
  turbo: TurboSummary | undefined;
}>;

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
};

const seconds = (milliseconds: number): string => (milliseconds / 1000).toFixed(1);

/** Each Vitest module's phase timings in every run, keyed by project and file. */
function vitestModules(runs: readonly RunEvidence[]) {
  const modules = new Map<string, Array<{ init: number; tests: number; collect: number; environmentSetup: number }>>();
  for (const run of runs) {
    for (const profile of run.vitest) {
      for (const module of profile.modules) {
        const key = `${module.file} [${module.project || profile.root}]`;
        const init = module.environmentSetup + module.prepare + module.setup + module.collect;
        modules.set(key, [...modules.get(key) ?? [], {
          init,
          tests: module.tests,
          collect: module.collect,
          environmentSetup: module.environmentSetup,
        }]);
      }
    }
  }
  return modules;
}

/** Every test the Playwright report lists, with its project and attempts. */
function playwrightTests(report: PlaywrightReport) {
  const tests: Array<PlaywrightTest & { title: string }> = [];
  const visit = (suite: PlaywrightSuite) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) tests.push({ ...test, title: `${spec.file}:${spec.line} ${spec.title}` });
    }
    for (const child of suite.suites ?? []) visit(child);
  };
  for (const suite of report.suites ?? []) visit(suite);
  return tests;
}

/**
 * The Markdown summary of a profile: each run's resources, then Vitest,
 * Playwright and Turbo rankings. Timings across several runs are medians;
 * Vitest module times add up across workers, so they exceed the wall time.
 */
export function summarize(runs: readonly RunEvidence[], top = 15): string {
  const lines = ['## Runs', '', '| Run | Exit | Wall s | Peak RSS MiB | Peak processes | Peak Node processes |', '| --- | --- | --- | --- | --- | --- |'];
  runs.forEach((run, index) => {
    lines.push(`| ${index + 1} | ${run.exitCode} | ${seconds(run.wallMs)} | ${run.peakRssMiB} | ${run.peakProcesses} | ${run.peakNodeProcesses} |`);
  });

  const vitest = runs.flatMap((run) => run.vitest);
  if (vitest.length > 0) {
    lines.push('', '## Vitest', '', '| Run | Root | Wall s | Pool and max workers | Workers used | Modules |', '| --- | --- | --- | --- | --- | --- |');
    runs.forEach((run, index) => {
      for (const profile of run.vitest) {
        const pools = profile.projects.map((project) => `${project.name || 'root'}: ${project.pool} ${project.maxWorkers}`).join(', ');
        const used = Math.max(0, ...profile.modules.map((module) => module.concurrencyId));
        lines.push(`| ${index + 1} | ${profile.root} | ${seconds(profile.wallMs)} | ${pools} | ${used} | ${profile.modules.length} |`);
      }
    });
    const modules = vitestModules(runs);
    const ranked = [...modules].map(([key, samples]) => ({
      key,
      samples: samples.length,
      init: median(samples.map((sample) => sample.init)),
      collect: median(samples.map((sample) => sample.collect)),
      environmentSetup: median(samples.map((sample) => sample.environmentSetup)),
      tests: median(samples.map((sample) => sample.tests)),
      spread: Math.max(...samples.map((sample) => sample.init + sample.tests)) - Math.min(...samples.map((sample) => sample.init + sample.tests)),
    })).sort((left, right) => right.init + right.tests - left.init - left.tests);
    const init = ranked.reduce((sum, module) => sum + module.init, 0);
    const tests = ranked.reduce((sum, module) => sum + module.tests, 0);
    lines.push(
      '',
      `Initialization (environment, prepare, setup, collect) is ${Math.round((100 * init) / Math.max(1, init + tests))}% of ${seconds(init + tests)} module-seconds over ${ranked.length} modules.`,
      '',
      '| Module | Runs | Total s | Init s | Collect s | Environment s | Tests s | Spread s |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
      ...ranked.slice(0, top).map((module) => `| ${module.key} | ${module.samples} | ${seconds(module.init + module.tests)} | ${seconds(module.init)} | ${seconds(module.collect)} | ${seconds(module.environmentSetup)} | ${seconds(module.tests)} | ${seconds(module.spread)} |`),
    );
    const cases = vitest.flatMap((profile) => profile.modules.flatMap((module) => module.cases.map((test) => ({ ...test, file: module.file }))));
    const retried = cases.filter((test) => test.retryCount > 0 || test.flaky);
    const failed = cases.filter((test) => test.state === 'failed');
    lines.push(
      '',
      `Cases: ${cases.length}; failed on the last attempt: ${failed.length}; retried: ${retried.length} (passed on a retry: ${retried.filter((test) => test.flaky).length}).`,
      '',
      '| Slowest case | Duration s | State |',
      '| --- | --- | --- |',
      ...[...cases].sort((left, right) => right.duration - left.duration).slice(0, top)
        .map((test) => `| ${test.file} › ${test.name} | ${seconds(test.duration)} | ${test.state} |`),
      ...[...failed, ...retried].map((test) => `- ${test.state}${test.flaky ? ' (flaky)' : ''}, ${test.retryCount} retries: ${test.file} › ${test.name}`),
    );
  }

  runs.forEach((run, index) => {
    if (!run.playwright) return;
    const tests = playwrightTests(run.playwright);
    const firstAttemptFailures = tests.filter((test) => !['passed', 'skipped'].includes(test.results[0]?.status ?? 'skipped'));
    const retryMs = tests.flatMap((test) => test.results.filter((result) => result.retry > 0)).reduce((sum, result) => sum + result.duration, 0);
    const projects = new Map<string, number>();
    for (const test of tests) projects.set(test.projectName, (projects.get(test.projectName) ?? 0) + 1);
    lines.push(
      '',
      `## Playwright, run ${index + 1}`,
      '',
      `Configured workers: ${run.playwright.config?.workers ?? 'unknown'}. Projects: ${[...projects].map(([project, count]) => `${project} (${count})`).join(', ')}.`,
      `Tests: ${tests.length}; failed on the first attempt: ${firstAttemptFailures.length}; passed on a retry: ${tests.filter((test) => test.status === 'flaky').length}; failed every attempt: ${tests.filter((test) => test.status === 'unexpected').length}; retry time: ${seconds(retryMs)} s.`,
      '',
      '| Slowest first attempt | Project | Duration s | Final |',
      '| --- | --- | --- | --- |',
      ...[...tests].sort((left, right) => (right.results[0]?.duration ?? 0) - (left.results[0]?.duration ?? 0)).slice(0, top)
        .map((test) => `| ${test.title} | ${test.projectName} | ${seconds(test.results[0]?.duration ?? 0)} | ${test.status} |`),
      ...firstAttemptFailures.map((test) => `- first attempt ${test.results[0]?.status}, final ${test.status}: [${test.projectName}] ${test.title}`),
    );
  });

  runs.forEach((run, index) => {
    if (!run.turbo) return;
    const tasks = (run.turbo.tasks ?? []).map((task) => ({
      taskId: task.taskId,
      cache: task.cache?.status ?? 'unknown',
      exitCode: task.execution?.exitCode,
      durationMs: (task.execution?.endTime ?? 0) - (task.execution?.startTime ?? 0),
    }));
    const hits = tasks.filter((task) => task.cache === 'HIT').length;
    lines.push(
      '',
      `## Turbo, run ${index + 1}`,
      '',
      `Tasks: ${tasks.length}; cache hits: ${hits}; misses: ${tasks.length - hits}.`,
      '',
      '| Slowest task | Cache | Duration s | Exit |',
      '| --- | --- | --- | --- |',
      ...tasks.sort((left, right) => right.durationMs - left.durationMs).slice(0, top)
        .map((task) => `| ${task.taskId} | ${task.cache} | ${seconds(task.durationMs)} | ${task.exitCode ?? ''} |`),
    );
  });
  return `${lines.join('\n')}\n`;
}
