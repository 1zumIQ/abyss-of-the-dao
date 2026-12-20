import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';

export type BrowserResourceSample = Readonly<{
  cpuMs: number;
  elapsedMs: number;
  heapUsedBytes: number;
  heapPeakBytes: number;
  heapTotalBytes: number;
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

/**
 * Sample browser resources while a benchmark interaction is running.
 * TaskDuration is Chromium's main-thread CPU time. Heap values come from the
 * same renderer target, so they describe the client memory that the test can
 * actually observe. The polling keeps a transient heap peak from being lost.
 */
export async function startBrowserResourceProbe(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const startedAt = performance.now();
  const initial = (await cdp.send('Performance.getMetrics')).metrics as CdpMetric[];
  const initialCpu = metric(initial, 'TaskDuration');
  let heapUsedBytes = 0;
  let heapPeakBytes = 0;
  let heapTotalBytes = 0;
  const timer = setInterval(() => {
    void sample();
  }, 10);
  const sample = async () => {
    const [result, memory] = await Promise.all([
      cdp.send('Performance.getMetrics'),
      page.evaluate(() => {
        const candidate = (performance as Performance & {
          memory?: { usedJSHeapSize?: number; totalJSHeapSize?: number };
        }).memory;
        return {
          used: candidate?.usedJSHeapSize ?? 0,
          total: candidate?.totalJSHeapSize ?? 0,
        };
      }),
    ]);
    const current = result.metrics as CdpMetric[];
    heapUsedBytes = Math.max(heapUsedBytes, memory.used, metric(current, 'JSHeapUsedSize'));
    heapPeakBytes = heapUsedBytes;
    heapTotalBytes = Math.max(heapTotalBytes, memory.total, metric(current, 'JSHeapTotalSize'));
  };
  return Object.freeze({
    stop: async (): Promise<BrowserResourceSample> => {
      if (timer) clearInterval(timer);
      await sample();
      const final = (await cdp.send('Performance.getMetrics')).metrics as CdpMetric[];
      await cdp.detach();
      return {
        cpuMs: Math.max(0, (metric(final, 'TaskDuration') - initialCpu) * 1_000),
        elapsedMs: Math.max(0, performance.now() - startedAt),
        heapUsedBytes,
        heapPeakBytes,
        heapTotalBytes,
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
  if (process.env.DAOYUAN_BENCHMARK !== 'true') return;
  const directory = process.env.DAOYUAN_BENCHMARK_DIR;
  if (!directory) throw new Error('Set DAOYUAN_BENCHMARK_DIR for browser benchmarks.');
  const browserVersion = page.context().browser()?.version();
  if (!browserVersion) throw new Error(`Missing browser version for ${suite}`);
  if (!metrics.length || metrics.some(({ value }) => !Number.isFinite(value) || value < 0)) {
    throw new Error(`Missing or invalid browser measurement for ${suite}`);
  }
  await mkdir(directory, { recursive: true });
  if (resources && Object.values(resources).some((value) => !Number.isFinite(value) || value < 0)) {
    throw new Error(`Missing or invalid browser resource measurement for ${suite}`);
  }
  await writeFile(join(directory, `${suite}-${randomUUID()}.json`), JSON.stringify({
    suite, browserVersion, metrics, ...(resources ? { resources } : {}),
  }), { flag: 'wx' });
}
