import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as z from 'zod';

import { createProductionSizedRegistryIndex } from '../../../testing/production-sized-registry-index';

let directory: string;
let publicationProbe: string;
let indexProbe: string;
let indexPath: string;
let indexSha256: string;
const heapLimitMiB = 128;
// The Registry Queue delivery below peaked at 83 MiB while each whole-Index
// pass built and retained full canonical serializations; it now needs 56 MiB.
const indexHeapLimitMiB = 70;
const reportSchema = z.object({
  shape: z.string(), submissionBytes: z.number(), artifactBytes: z.number(), documentBytes: z.number(),
  materializedEntries: z.number(),
});
const indexReportSchema = z.object({ indexBytes: z.number(), publishedBytes: z.number() });

async function bundleProbe(source: URL): Promise<string> {
  const entryPoint = fileURLToPath(source);
  const outfile = join(directory, `${basename(entryPoint, '.ts')}.mjs`);
  await build({
    entryPoints: [entryPoint],
    outfile, bundle: true, platform: 'node', format: 'esm',
    conditions: ['react-server'], mainFields: ['module', 'main'], external: ['node:*'],
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: 'silent',
  });
  return outfile;
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'daoyuan-publication-heap-'));
  [publicationProbe, indexProbe] = await Promise.all([
    bundleProbe(new URL('../../../testing/publication-memory-probe.ts', import.meta.url)),
    bundleProbe(new URL('../../../testing/registry-index-memory-probe.ts', import.meta.url)),
  ]);
  const index = await createProductionSizedRegistryIndex();
  indexPath = join(directory, 'index.json');
  indexSha256 = index.identity.sha256;
  await writeFile(indexPath, index.identity.bytes);
}, 120_000);

afterAll(async () => {
  if (directory !== undefined) await rm(directory, { recursive: true, force: true });
});

// A bounded Node heap is a regression guard, not a Worker memory measurement:
// ArrayBuffers, the runtime baseline and provider buffers are separate costs.
describe('large signed publication memory regressions', () => {
  it.each(['dense', 'prose', 'unsplittable', 'script'])(`publishes and materializes %s with a ${heapLimitMiB} MiB old-space cap`, async (shape) => {
    const { stdout } = await promisify(execFile)(process.execPath, [
      `--max-old-space-size=${heapLimitMiB}`, publicationProbe, shape,
    ], { timeout: 240_000, maxBuffer: 1_024 * 1_024 });
    const report = reportSchema.parse(JSON.parse(stdout));
    expect(report.shape).toBe(shape);
    expect(report.artifactBytes).toBeGreaterThan(16_000_000);
    expect(report.documentBytes).toBeGreaterThan(16_000_000);
    expect(report.materializedEntries).toBe(shape === 'script' ? 7 : 6);
  }, 240_000);
});

describe('Registry Index memory regressions', () => {
  it(`reads, composes, publishes and rereads a catalog-sized Index with a ${indexHeapLimitMiB} MiB old-space cap`, async () => {
    const { stdout } = await promisify(execFile)(process.execPath, [
      `--max-old-space-size=${indexHeapLimitMiB}`, indexProbe, indexPath, indexSha256,
    ], { timeout: 120_000, maxBuffer: 1_024 * 1_024 });
    const report = indexReportSchema.parse(JSON.parse(stdout));
    // The shipped catalog Index was 2.6 MB when its Queue deliveries ran out of memory.
    expect(report.indexBytes).toBeGreaterThan(2_500_000);
    expect(report.publishedBytes).toBeGreaterThan(report.indexBytes);
  }, 120_000);
});
