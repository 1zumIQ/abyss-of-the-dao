import { availableParallelism, cpus, loadavg, totalmem } from 'node:os';
import * as z from 'zod';

// A run must contain every interaction, even when none of them produced a long task.
const suites = {
  'wiki-portrait-layout': ['first-layout-frame', 'longest-frame', 'longest-task'],
  'wiki-presented-portrait': [
    'first-presented-frame-gap', 'returning-frame-gap',
    'warm-first-target', 'warm-stable', 'warm-frame-gap',
  ],
  'wiki-gallery-reorder': ['sort-long-task', 'filter-long-task', 'scroll-frame-gap'],
  'registry-directory': ['sort-latest-long-task', 'sort-random-long-task', 'filter-toggle-long-task', 'scroll-frame-gap'],
};

const observation = z.object({
  suite: z.enum(Object.keys(suites) as (keyof typeof suites)[]),
  browserVersion: z.string().regex(/^\d+(?:\.\d+)+$/u),
  metrics: z.array(z.object({
    name: z.string(),
    unit: z.literal('ms'),
    value: z.number().nonnegative(),
    targetMs: z.number().positive(),
    throttle: z.number().positive(),
  })),
  resources: z.object({
    cpuMs: z.number().nonnegative(),
    elapsedMs: z.number().nonnegative(),
    heapUsedBytes: z.number().nonnegative(),
    heapPeakBytes: z.number().nonnegative(),
    heapTotalBytes: z.number().nonnegative(),
    totalMemoryBytes: z.number().nonnegative().optional(),
    totalMemoryPeakBytes: z.number().nonnegative().optional(),
    totalMemorySupported: z.boolean().optional(),
    domNodes: z.number().nonnegative().optional(),
    domNodesPeak: z.number().nonnegative().optional(),
    documents: z.number().nonnegative().optional(),
    documentsPeak: z.number().nonnegative().optional(),
    jsEventListeners: z.number().nonnegative().optional(),
    jsEventListenersPeak: z.number().nonnegative().optional(),
    longTaskCount: z.number().nonnegative().optional(),
    longTaskTotalMs: z.number().nonnegative().optional(),
    longTaskMaxMs: z.number().nonnegative().optional(),
  }).optional(),
});

export const browserResources = observation.shape.resources.unwrap();

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Read only the samples emitted by this invocation of Playwright. */
export function benchmarkRound(files: unknown[]) {
  const reports = files.map((file) => observation.parse(file));
  const browserVersion = reports[0]?.browserVersion;
  if (reports.some((item) => item.browserVersion !== browserVersion)) throw new Error('Different Chromium versions in a round.');
  const metrics = Object.entries(suites).flatMap(([suite, names]) => {
    const matching = reports.filter((item) => item.suite === suite);
    if (matching.length !== 1) throw new RangeError(`Expected one report for ${suite}, got ${matching.length}.`);
    const rows = matching[0]!.metrics;
    if (rows.some((row) => !names.includes(row.name))) throw new Error(`Unexpected metric in ${suite}.`);
    return names.map((name) => {
      const samples = rows.filter((row) => row.name === name);
      const first = samples[0];
      const expected = suite === 'wiki-portrait-layout' ? 4 : suite === 'wiki-presented-portrait' ? 1 : undefined;
      if (!first || (expected !== undefined && samples.length !== expected)) {
        throw new RangeError(`Incomplete samples for ${suite}/${name}.`);
      }
      const { throttle, targetMs } = first;
      if (samples.some((row) => row.throttle !== throttle || row.targetMs !== targetMs)) {
        throw new Error(`Inconsistent measurements for ${suite}/${name}.`);
      }
      const values = samples.map((row) => row.value);
      // Keep the original per-interaction statistic. A slower browser can
      // produce fewer frames, so each round gets equal weight in the summary.
      const value = suite === 'wiki-portrait-layout' ? median(values) : Math.max(...values);
      return { suite, name, throttle, targetMs, values, value };
    });
  });
  const resources = reports.flatMap((item) => item.resources ?? []);
  const resource = resources.length === 0 ? undefined : resources.reduce((total, item) => ({
    cpuMs: total.cpuMs + item.cpuMs,
    elapsedMs: total.elapsedMs + item.elapsedMs,
    heapUsedBytes: Math.max(total.heapUsedBytes, item.heapUsedBytes),
    heapPeakBytes: Math.max(total.heapPeakBytes, item.heapPeakBytes),
    heapTotalBytes: Math.max(total.heapTotalBytes, item.heapTotalBytes),
    totalMemoryBytes: Math.max(total.totalMemoryBytes ?? 0, item.totalMemoryBytes ?? 0),
    totalMemoryPeakBytes: Math.max(total.totalMemoryPeakBytes ?? 0, item.totalMemoryPeakBytes ?? 0),
    totalMemorySupported: total.totalMemorySupported || item.totalMemorySupported === true,
    domNodes: item.domNodes ?? total.domNodes,
    domNodesPeak: Math.max(total.domNodesPeak ?? 0, item.domNodesPeak ?? 0),
    documents: item.documents ?? total.documents,
    documentsPeak: Math.max(total.documentsPeak ?? 0, item.documentsPeak ?? 0),
    jsEventListeners: item.jsEventListeners ?? total.jsEventListeners,
    jsEventListenersPeak: Math.max(total.jsEventListenersPeak ?? 0, item.jsEventListenersPeak ?? 0),
    longTaskCount: (total.longTaskCount ?? 0) + (item.longTaskCount ?? 0),
    longTaskTotalMs: (total.longTaskTotalMs ?? 0) + (item.longTaskTotalMs ?? 0),
    longTaskMaxMs: Math.max(total.longTaskMaxMs ?? 0, item.longTaskMaxMs ?? 0),
  }));
  return { browserVersion, metrics, resources: resource };
}

export type Round = ReturnType<typeof benchmarkRound> & { revision: 'base' | 'candidate'; round: number };

function stats(values: number[], target: number) {
  return {
    median: median(values), min: Math.min(...values), max: Math.max(...values),
    aboveTarget: values.filter((value) => value > target).length,
  };
}

export function benchmarkSummary(rounds: Round[]) {
  const firstCandidate = rounds.find((run) => run.revision === 'candidate')!;
  const firstBase = rounds.find((run) => run.revision === 'base');
  if (rounds.some((item) => item.browserVersion !== firstCandidate.browserVersion)) {
    throw new Error('Use the same Chromium version for every round and revision.');
  }
  return firstCandidate.metrics.map(({ suite, name, throttle, targetMs }, index) => {
    const targets = { candidate: targetMs, base: firstBase?.metrics[index]?.targetMs ?? targetMs };
    const samples = { base: [] as number[], candidate: [] as number[] };
    for (const run of rounds) {
      const measurement = run.metrics[index]!;
      if (measurement.throttle !== throttle || measurement.targetMs !== targets[run.revision]) {
        throw new Error(`Different throttle or target for ${suite}/${name} across rounds.`);
      }
      if (run.round > 0) samples[run.revision].push(measurement.value);
    }
    const candidate = stats(samples.candidate, targetMs);
    const base = samples.base.length > 0 ? stats(samples.base, targets.base) : null;
    const deltaPercent = base?.median ? 100 * (candidate.median - base.median) / base.median : null;
    return { suite, name, throttle, targetMs, base, candidate, deltaPercent };
  });
}

function resourceStats(values: readonly number[]) {
  return { median: median(values), min: Math.min(...values), max: Math.max(...values) };
}

/** Median [min–max], as every benchmark table prints it. */
export function formatBenchmarkStats({ median, min, max }: Readonly<{ median: number; min: number; max: number }>): string {
  return `${median.toFixed(1)} [${min.toFixed(1)}–${max.toFixed(1)}]`;
}

export function formatBenchmarkRange(values: readonly number[]): string {
  return formatBenchmarkStats(resourceStats(values));
}

/** The host facts a benchmark records; call it before the first run, so the load is the one at the start. */
export function hostEvidence() {
  return {
    platform: `${process.platform} ${process.arch}`,
    cpu: cpus()[0]?.model ?? null,
    availableParallelism: availableParallelism(),
    totalMemoryMiB: Math.round(totalmem() / 1024 / 1024),
    loadAverageAtStart: loadavg(),
  };
}

/** Summarize optional browser CPU and memory samples without changing timing rows. */
export function benchmarkResourceSummary(rounds: Round[]) {
  const names = [
    'cpuMs', 'elapsedMs', 'heapUsedBytes', 'heapPeakBytes', 'heapTotalBytes',
    'totalMemoryBytes', 'totalMemoryPeakBytes', 'domNodes', 'domNodesPeak',
    'documents', 'documentsPeak', 'jsEventListeners', 'jsEventListenersPeak',
    'longTaskCount', 'longTaskTotalMs', 'longTaskMaxMs',
  ] as const;
  return names.flatMap((name) => {
    const values = { base: [] as number[], candidate: [] as number[] };
    for (const round of rounds) {
      const value = round.resources?.[name];
      if (value !== undefined && round.round > 0) values[round.revision].push(value);
    }
    if (!values.candidate.length) return [];
    const candidate = resourceStats(values.candidate);
    const base = values.base.length ? resourceStats(values.base) : null;
    return [{ name, base, candidate, deltaPercent: base && base.median ? 100 * (candidate.median - base.median) / base.median : null }];
  });
}
