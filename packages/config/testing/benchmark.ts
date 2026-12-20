import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Page } from '@playwright/test';

const executeFile = promisify(execFile);

export type BrowserResourceSample = Readonly<{
  cpuMs: number;
  elapsedMs: number;
  heapUsedBytes: number;
  heapPeakBytes: number;
  heapTotalBytes: number;
  rendererRssBytes: number;
  rendererRssPeakBytes: number;
  rendererRssSupported: boolean;
  rendererRssSamples: number;
  rendererRssSamplingIntervalMs: number;
  totalMemoryBytes: number;
  totalMemoryPeakBytes: number;
  totalMemorySupported: boolean;
  domNodes: number;
  domNodesPeak: number;
  documents: number;
  documentsPeak: number;
  jsEventListeners: number;
  jsEventListenersPeak: number;
  longTaskCount: number;
  longTaskTotalMs: number;
  longTaskMaxMs: number;
}>;

export type BenchmarkMetric = Readonly<{
  name: string;
  unit: 'ms';
  value: number;
  targetMs: number;
  throttle: number;
}>;

type CdpMetric = Readonly<{ name: string; value: number }>;

function metric(metrics: readonly CdpMetric[], name: string): number {
  return metrics.find((item) => item.name === name)?.value ?? 0;
}

/** Browser benchmarks record evidence; the same suites run as CI gates otherwise. */
function benchmarking(): boolean {
  return process.env.DAOYUAN_BENCHMARK === 'true';
}

/** Counts each document's long tasks for the probe; installed in every document it samples. */
function installLongTaskCounter() {
  const key = '__daoyuanBrowserResourceProbe';
  const target = window as unknown as Record<string, { longTaskCount: number; longTaskTotalMs: number; longTaskMaxMs: number }>;
  if (target[key]) return;
  const state = { longTaskCount: 0, longTaskTotalMs: 0, longTaskMaxMs: 0 };
  target[key] = state;
  if (typeof PerformanceObserver !== 'function') return;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        state.longTaskCount += 1;
        state.longTaskTotalMs += entry.duration;
        state.longTaskMaxMs = Math.max(state.longTaskMaxMs, entry.duration);
      }
    }).observe({ type: 'longtask', buffered: true });
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Long Task timing is an optional browser diagnostic and its absence must not affect the interaction under test.
  } catch {
    // Long Task timing is unavailable in some browsers.
  }
}

/**
 * Sample browser resources while a benchmark interaction is running.
 * TaskDuration is Chromium's main-thread CPU time. Heap values come from the
 * same renderer target, so they describe the client memory that the test can
 * actually observe. The polling keeps a transient heap peak from being lost.
 * Outside a benchmark run the probe samples nothing and `stop` returns
 * undefined, so a CI gate measures the interaction without it.
 */
export async function startBrowserResourceProbe(page: Page): Promise<Readonly<{
  stop: () => Promise<BrowserResourceSample | undefined>;
}>> {
  if (!benchmarking()) return Object.freeze({ stop: async () => undefined });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const startedAt = performance.now();
  const initial = (await cdp.send('Performance.getMetrics')).metrics as CdpMetric[];
  const initialCpu = metric(initial, 'TaskDuration');
  let heapUsedBytes = 0;
  let heapPeakBytes = 0;
  let heapTotalBytes = 0;
  let rendererRssBytes = 0;
  let rendererRssPeakBytes = 0;
  let rendererRssSupported = false;
  let rendererRssSamples = 0;
  let rendererRssLastAt = 0;
  const rendererRssIntervals: number[] = [];
  let totalMemoryBytes = 0;
  let totalMemoryPeakBytes = 0;
  let totalMemorySupported = false;
  let domNodes = 0;
  let domNodesPeak = 0;
  let documents = 0;
  let documentsPeak = 0;
  let jsEventListeners = 0;
  let jsEventListenersPeak = 0;
  let sampling = false;
  let rssSampling = false;
  const sampleRendererRss = async () => {
    if (rssSampling) return;
    rssSampling = true;
    try {
      const { stdout } = await executeFile('ps', ['-A', '-o', 'rss=,command=']);
      let totalKiB = 0;
      for (const line of stdout.split('\n')) {
        const match = /^\s*(\d+)\s+(.*)$/u.exec(line);
        if (!match || !match[2]!.includes('chrome-headless-shell') || !match[2]!.includes('--type=renderer')) continue;
        totalKiB += Number(match[1]);
      }
      if (totalKiB === 0) return;
      rendererRssSupported = true;
      const sampledAt = performance.now();
      if (rendererRssLastAt > 0) rendererRssIntervals.push(sampledAt - rendererRssLastAt);
      rendererRssLastAt = sampledAt;
      rendererRssSamples += 1;
      rendererRssBytes = totalKiB * 1024;
      rendererRssPeakBytes = Math.max(rendererRssPeakBytes, rendererRssBytes);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- External RSS is optional and Chromium metrics remain valid when ps is unavailable.
    } catch {
      // Chromium metrics remain valid when ps is unavailable.
    } finally {
      rssSampling = false;
    }
  };
  const rssTimer = setInterval(() => void sampleRendererRss(), 20);
  const timer = setInterval(() => {
    // A navigation destroys the sampled document mid-read. The next sample
    // reads its successor, and `stop` samples the settled page.
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A sample lost to navigation is replaced by the next one; stop() still fails on its own sample.
    if (!sampling) void sample().catch(() => {});
  }, 10);
  const sample = async () => {
    sampling = true;
    try {
      const [result, memory, counters, longTasks] = await Promise.all([
        cdp.send('Performance.getMetrics'),
        page.evaluate(async () => {
          const candidate = (performance as Performance & {
            memory?: { usedJSHeapSize?: number; totalJSHeapSize?: number };
            measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }>;
          }).memory;
          const measure = (performance as Performance & {
            measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }>;
          }).measureUserAgentSpecificMemory;
          const clientMemory = typeof measure === 'function'
            ? await measure().then(({ bytes }) => ({ supported: true, bytes })).catch(() => ({ supported: false, bytes: 0 }))
            : { supported: false, bytes: 0 };
          return {
            used: candidate?.usedJSHeapSize ?? 0,
            total: candidate?.totalJSHeapSize ?? 0,
            clientMemory,
          };
        }),
        cdp.send('Memory.getDOMCounters').catch(() => ({ nodes: 0, documents: 0, jsEventListeners: 0 })),
        page.evaluate(() => {
          const key = '__daoyuanBrowserResourceProbe';
          const state = (window as unknown as Record<string, { longTaskCount: number; longTaskTotalMs: number; longTaskMaxMs: number } | undefined>)[key];
          return state ?? { longTaskCount: 0, longTaskTotalMs: 0, longTaskMaxMs: 0 };
        }),
      ]);
      const current = result.metrics as CdpMetric[];
      heapUsedBytes = Math.max(heapUsedBytes, memory.used, metric(current, 'JSHeapUsedSize'));
      heapPeakBytes = heapUsedBytes;
      heapTotalBytes = Math.max(heapTotalBytes, memory.total, metric(current, 'JSHeapTotalSize'));
      totalMemorySupported ||= memory.clientMemory.supported;
      totalMemoryBytes = Math.max(totalMemoryBytes, memory.clientMemory.bytes);
      totalMemoryPeakBytes = totalMemoryBytes;
      domNodes = counters.nodes;
      domNodesPeak = Math.max(domNodesPeak, counters.nodes);
      documents = counters.documents;
      documentsPeak = Math.max(documentsPeak, counters.documents);
      jsEventListeners = counters.jsEventListeners;
      jsEventListenersPeak = Math.max(jsEventListenersPeak, counters.jsEventListeners);
      longTaskCount = longTasks.longTaskCount;
      longTaskTotalMs = longTasks.longTaskTotalMs;
      longTaskMaxMs = longTasks.longTaskMaxMs;
    } finally {
      sampling = false;
    }
  };
  let longTaskCount = 0;
  let longTaskTotalMs = 0;
  let longTaskMaxMs = 0;
  await page.addInitScript(installLongTaskCounter);
  await page.evaluate(installLongTaskCounter);
  return Object.freeze({
    stop: async (): Promise<BrowserResourceSample | undefined> => {
      if (timer) clearInterval(timer);
      clearInterval(rssTimer);
      await sample();
      await sampleRendererRss();
      const final = (await cdp.send('Performance.getMetrics')).metrics as CdpMetric[];
      await cdp.detach();
      return {
        cpuMs: Math.max(0, (metric(final, 'TaskDuration') - initialCpu) * 1_000),
        elapsedMs: Math.max(0, performance.now() - startedAt),
        heapUsedBytes,
        heapPeakBytes,
        heapTotalBytes,
        rendererRssBytes,
        rendererRssPeakBytes,
        rendererRssSupported,
        rendererRssSamples,
        rendererRssSamplingIntervalMs: rendererRssIntervals.length === 0
          ? 0
          : [...rendererRssIntervals].sort((left, right) => left - right)[Math.floor(rendererRssIntervals.length / 2)]!,
        totalMemoryBytes,
        totalMemoryPeakBytes,
        totalMemorySupported,
        domNodes,
        domNodesPeak,
        documents,
        documentsPeak,
        jsEventListeners,
        jsEventListenersPeak,
        longTaskCount,
        longTaskTotalMs,
        longTaskMaxMs,
      };
    },
  });
}

/** Preserve all samples from one browser run, including those above the target. */
export async function writeBenchmark(
  page: Page,
  suite: string,
  metrics: readonly BenchmarkMetric[],
  resources?: BrowserResourceSample,
) {
  if (!benchmarking()) return;
  const directory = process.env.DAOYUAN_BENCHMARK_DIR;
  if (!directory) throw new Error('Set DAOYUAN_BENCHMARK_DIR for browser benchmarks.');
  const browserVersion = page.context().browser()?.version();
  if (!browserVersion) throw new Error(`Missing browser version for ${suite}`);
  if (!metrics.length || metrics.some(({ value }) => !Number.isFinite(value) || value < 0)) {
    throw new Error(`Missing or invalid browser measurement for ${suite}`);
  }
  await mkdir(directory, { recursive: true });
  if (resources && Object.entries(resources).some(([key, value]) => !['totalMemorySupported', 'rendererRssSupported'].includes(key)
    && (typeof value !== 'number' || !Number.isFinite(value) || value < 0))) {
    throw new Error(`Missing or invalid browser resource measurement for ${suite}`);
  }
  await writeFile(join(directory, `${suite}-${randomUUID()}.json`), JSON.stringify({
    suite, browserVersion, metrics, ...(resources ? { resources } : {}),
  }), { flag: 'wx' });
}
