import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { describe, expect, it } from 'vitest';

const HEAP_LIMIT_MIB = 128;

describe('publication artifact heap budget', () => {
  it(`builds long Markdown entries within a ${HEAP_LIMIT_MIB} MiB heap`, async () => {
    const { stdout } = await promisify(execFile)(process.execPath, [
      `--max-old-space-size=${HEAP_LIMIT_MIB}`,
      '--conditions=react-server',
      '--import',
      'tsx',
      fileURLToPath(new URL('../../testing/artifact-heap-probe.ts', import.meta.url)),
    ], { cwd: fileURLToPath(new URL('../..', import.meta.url)) });

    expect(Number(stdout.trim())).toBeGreaterThan(0);
  }, 240_000);
});
