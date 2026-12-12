import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { verifyVinextPatches } from './verify-patches';

let temporaryDirectory: string | undefined;

function writeManifest(input: unknown): string {
  temporaryDirectory = mkdtempSync(join(tmpdir(), 'daoyuan-vinext-patches-'));
  const path = join(temporaryDirectory, 'manifest.json');
  writeFileSync(path, JSON.stringify(input));
  return path;
}

/** A manifest the schema refuses, with an issue at `path`. */
function incompatibleAt(path: readonly (string | number)[]) {
  return { cause: { name: 'ZodError', issues: expect.arrayContaining([expect.objectContaining({ path })]) } };
}

describe('vinext patch contract', () => {
  afterEach(() => {
    if (temporaryDirectory) rmSync(temporaryDirectory, { recursive: true });
    temporaryDirectory = undefined;
  });

  it('accepts the installed package capabilities', async () => {
    await expect(verifyVinextPatches()).resolves.toMatchObject({
      package: 'vinext',
      packageVersion: '1.4.8',
    });
  });

  it('rejects an incomplete patch capability set', async () => {
    const installed = await verifyVinextPatches();
    await expect(verifyVinextPatches(writeManifest({
      ...installed, capabilities: installed.capabilities.slice(1),
    }))).rejects.toMatchObject(incompatibleAt(['capabilities']));
  });

  it('rejects another package version with the same capabilities', async () => {
    const installed = await verifyVinextPatches();
    await expect(verifyVinextPatches(writeManifest({
      ...installed, packageVersion: '1.4.7',
    }))).rejects.toMatchObject(incompatibleAt(['packageVersion']));
  });
});
