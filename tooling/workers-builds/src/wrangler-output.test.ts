import { appendFile, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { captureWranglerOutput } from './wrangler-output';

const VERSION = '66f03bd5-1fd2-41e8-92d0-d10c0a24f4c2';
const deployEntry = (version: string) => `${JSON.stringify({ type: 'deploy', version: 1, version_id: version })}\n`;

describe('Wrangler output capture', () => {
  let directory: string;
  beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), 'wrangler-output-capture-')); });
  afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

  it('leaves a Workers Builds output directory to Wrangler and reads only the file it wrote', async () => {
    // An earlier Wrangler command in the same build already wrote here.
    await writeFile(join(directory, 'wrangler-output-2026-11-23_05-54-10_120-0a1b2c.json'), deployEntry('00000000-0000-4000-8000-000000000000'));
    const capture = await captureWranglerOutput({ WRANGLER_OUTPUT_FILE_DIRECTORY: directory }, '/');

    await writeFile(join(directory, 'wrangler-output-2026-11-23_05-56-40_796-3d4e5f.json'), deployEntry(VERSION));

    expect(capture.environment).toEqual({});
    expect(await capture.read()).toBe(deployEntry(VERSION).trimEnd());
    await capture.dispose();
    expect(await readdir(directory)).toHaveLength(2);
  });

  it('keeps an inherited output file and reads only what this command appended', async () => {
    const path = join(directory, 'output.json');
    await writeFile(path, deployEntry('00000000-0000-4000-8000-000000000000'));
    const capture = await captureWranglerOutput({ WRANGLER_OUTPUT_FILE_PATH: 'output.json' }, directory);

    await appendFile(path, deployEntry(VERSION));

    expect(capture.environment).toEqual({});
    expect(await capture.read()).toBe(deployEntry(VERSION));
    await capture.dispose();
    await expect(stat(path)).resolves.toBeDefined();
  });

  it('gives a command outside Workers Builds its own temporary file and removes it', async () => {
    const capture = await captureWranglerOutput({}, directory);
    const path = capture.environment.WRANGLER_OUTPUT_FILE_PATH!;

    await writeFile(path, deployEntry(VERSION));

    expect(await capture.read()).toBe(deployEntry(VERSION));
    await capture.dispose();
    await expect(stat(path)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
