import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';

export type BenchmarkMetric = Readonly<{
  name: string;
  unit: 'ms';
  value: number;
  targetMs: number;
  throttle: number;
}>;

/** Preserve all samples from one browser run, including those above the target. */
export async function writeBenchmark(page: Page, suite: string, metrics: readonly BenchmarkMetric[]) {
  if (process.env.DAOYUAN_BENCHMARK !== 'true') return;
  const directory = process.env.DAOYUAN_BENCHMARK_DIR;
  if (!directory) throw new Error('Set DAOYUAN_BENCHMARK_DIR for browser benchmarks.');
  const browserVersion = page.context().browser()?.version();
  if (!browserVersion) throw new Error(`Missing browser version for ${suite}`);
  if (!metrics.length || metrics.some(({ value }) => !Number.isFinite(value) || value < 0)) {
    throw new Error(`Missing or invalid browser measurement for ${suite}`);
  }
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, `${suite}-${randomUUID()}.json`), JSON.stringify({
    suite, browserVersion, metrics,
  }), { flag: 'wx' });
}
