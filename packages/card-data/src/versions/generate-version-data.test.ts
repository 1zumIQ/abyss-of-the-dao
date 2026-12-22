import nodeFs from 'node:fs';
import fs from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { assertVersionArtifactsCurrent, planVersionArtifacts, writeVersionArtifacts } from './generate-version-data';

afterEach(() => vi.restoreAllMocks());

const openingData = /\/opening\/builtin-data\.json$/u;

describe('generated version artifacts', () => {
  it('finds every committed artifact current', async () => {
    const artifacts = await planVersionArtifacts();
    expect(artifacts.filter(({ state }) => state !== 'current')).toEqual([]);
    expect(artifacts.map(({ label }) => label)).toEqual(expect.arrayContaining([
      'published-loaders', 'character-pools', 'bundle-bindings', 'bundle-identities', 'opening:builtin-data',
    ]));
  });

  it('fails the gate and names a stale artifact', async () => {
    const readFileSync = nodeFs.readFileSync;
    vi.spyOn(nodeFs, 'readFileSync').mockImplementation(((target: string, options: never) => (
      openingData.test(target) ? '{}\n' : readFileSync(target, options)
    )) as typeof readFileSync);
    await expect(assertVersionArtifactsCurrent()).rejects.toThrow('opening:builtin-data (stale)');
  });

  it('fails the gate and names a missing artifact', async () => {
    const existsSync = nodeFs.existsSync;
    vi.spyOn(nodeFs, 'existsSync').mockImplementation((target) => !openingData.test(String(target)) && existsSync(target));
    await expect(assertVersionArtifactsCurrent()).rejects.toThrow('opening:builtin-data (missing)');
  });

  it('writes nothing when a declared source cannot be read', async () => {
    const readFile = fs.readFile;
    vi.spyOn(fs, 'readFile').mockImplementation(async (target, options) => {
      if (String(target).endsWith('/cards/5.3.0/source.json')) throw new Error('Missing reviewed source');
      return readFile(target, options);
    });
    const writeFileSync = vi.spyOn(nodeFs, 'writeFileSync').mockReturnValue();
    await expect(writeVersionArtifacts()).rejects.toThrow('Missing reviewed source');
    expect(writeFileSync).not.toHaveBeenCalled();
  });
});
