import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as z from 'zod';

let directory: string;
let entrypoint: string;
const heapLimitMiB = 128;
const resultSchema = z.object({
  shape: z.enum(['control', 'large']),
  status: z.literal('completed'),
  gate: z.literal('passed'),
  candidateHash: z.string().regex(/^[0-9a-f]{64}$/u),
  candidateBytes: z.number().int().positive(),
  candidateEntries: z.number().int().positive(),
});

beforeAll(async () => {
  directory = await mkdtemp(join(
    fileURLToPath(new URL('../../../', import.meta.url)),
    '.validation-finalize-memory-',
  ));
  entrypoint = join(directory, 'probe.mjs');
  await build({
    entryPoints: [fileURLToPath(new URL('../../../tooling/testing/validation-finalization-memory-probe.ts', import.meta.url))],
    outfile: entrypoint,
    bundle: true,
    platform: 'node',
    format: 'esm',
    conditions: ['react-server'],
    mainFields: ['module', 'main'],
    external: [
      'node:*',
      // Bundle the harness with Validation's schema graph. Loading it through
      // tsx would add a second schema graph to the measured process.
      fileURLToPath(import.meta.resolve('@daoyuan/database/tooling/workshop/migration-contract')),
      '@electric-sql/pglite',
    ],
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: 'silent',
  });
});

afterAll(async () => {
  if (directory !== undefined) await rm(directory, { recursive: true, force: true });
});

describe('validation finalization memory budget', () => {
  // This Node old-space cap includes the JS runtime, schema, and PGlite wrapper.
  // PGlite WASM/external memory is outside it, so this is not a Worker total-memory measurement.
  it.each(['control', 'large'] as const)(
    `finalizes the %s snapshot under a ${heapLimitMiB} MiB Node old-space cap`,
    async (shape) => {
      const { stdout } = await promisify(execFile)(process.execPath, [
        `--max-old-space-size=${heapLimitMiB}`,
        '--expose-gc',
        '--import',
        'tsx',
        entrypoint,
        shape,
      ], {
        // tsx retains the shared disk cache's entire file listing at startup.
        // Keep unrelated cached transforms outside this probe's heap budget.
        env: { ...process.env, TSX_DISABLE_CACHE: '1' },
        timeout: 300_000,
        maxBuffer: 1_024 * 1_024,
      });
      const result = resultSchema.parse(JSON.parse(stdout));
      expect(result.shape).toBe(shape);
      expect(result.candidateEntries).toBe(shape === 'large' ? 6 : 1);
      if (shape === 'large') {
        expect(result.candidateBytes).toBeGreaterThan(16_000_000);
      } else {
        expect(result.candidateBytes).toBeLessThan(1_000_000);
      }
    },
    300_000,
  );
});
