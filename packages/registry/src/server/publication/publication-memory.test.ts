import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

let directory: string;
let entrypoint: string;
const heapLimitMiB = 128;
const reportSchema = z.object({
  shape: z.string(), submissionBytes: z.number(), artifactBytes: z.number(), documentBytes: z.number(),
  samples: z.array(z.object({ stage: z.string(), heap: z.number(), arrayBuffers: z.number() })),
});

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'daoyuan-publication-heap-'));
  entrypoint = join(directory, 'probe.mjs');
  await build({
    entryPoints: [fileURLToPath(new URL('../../../testing/publication-memory-probe.ts', import.meta.url))],
    outfile: entrypoint, bundle: true, platform: 'node', format: 'esm',
    conditions: ['react-server'], mainFields: ['module', 'main'], external: ['node:*'],
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: 'silent',
  });
});

afterAll(async () => {
  if (directory !== undefined) await rm(directory, { recursive: true, force: true });
});

describe('large signed publication memory regressions', () => {
  // A bounded Node heap is a regression guard, not a Worker memory measurement:
  // ArrayBuffers, the runtime baseline and provider buffers are separate costs.
  it.each(['dense', 'prose', 'unsplittable', 'script'])(`publishes and rechecks %s with a ${heapLimitMiB} MiB old-space cap`, async (shape) => {
    const { stdout } = await promisify(execFile)(process.execPath, [
      `--max-old-space-size=${heapLimitMiB}`, entrypoint, shape,
    ], { timeout: 240_000, maxBuffer: 1_024 * 1_024 });
    const report = reportSchema.parse(JSON.parse(stdout));
    expect(report.shape).toBe(shape);
    expect(report.artifactBytes).toBeGreaterThan(16_000_000);
    expect(report.documentBytes).toBeGreaterThan(16_000_000);
    expect(report.samples.map(({ stage }) => stage)).toContain('published-and-read-back');
    expect(report.samples.map(({ stage }) => stage)).toContain('rechecked');
  }, 240_000);
});
