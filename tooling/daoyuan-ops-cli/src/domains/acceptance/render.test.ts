import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { summarizeRun } from './render';
import { runPromise } from '@daoyuan/effect-kit/run';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'daoyuan-render-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('a run summary', () => {
  it('reads a run that was never written as missing', async () => {
    await expect(runPromise(summarizeRun(root, { DAOYUAN_RUNS_DIR: root }, 'run-1'))).resolves.toEqual({ runId: 'run-1', state: 'missing' });
  });

  it('fails on a run record it cannot read instead of calling the run missing', async () => {
    await mkdir(join(root, 'run-1'));
    await writeFile(join(root, 'run-1', 'run.json'), '{"id":');

    await expect(runPromise(summarizeRun(root, { DAOYUAN_RUNS_DIR: root }, 'run-1'))).rejects.toBeInstanceOf(SyntaxError);
    await expect(runPromise(summarizeRun(root, { DAOYUAN_RUNS_DIR: root }, '../run-1'))).rejects.toThrow('Invalid run id ../run-1');
  });
});
