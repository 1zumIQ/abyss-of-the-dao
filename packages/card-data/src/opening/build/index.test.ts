import { readFileSync } from 'node:fs';
import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import { getOpeningBuiltinData } from '@daoyuan/card-data/opening';
import { extractOpeningSourceData } from './extract';
import fs from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertOpeningArtifactsCurrent, writeOpeningArtifacts } from './index';
import { runPromise } from '@daoyuan/effect-kit/run';

afterEach(() => vi.restoreAllMocks());

describe('generated opening projections', () => {
  it.each(OPENING_CORE_VERSIONS)('reconstructs all keyed literal data from %s without evaluating the source', (version) => {
    const raw: unknown = JSON.parse(readFileSync(catalogDataCardSourcePath(version), 'utf8'));
    expect(getOpeningBuiltinData(version)).toEqual(extractOpeningSourceData(raw));
  });

  it('keeps every checked-in supported snapshot and identity current', async () => {
    await expect(runPromise(assertOpeningArtifactsCurrent())).resolves.toBeUndefined();
  });

  it.each(['builtin-data.json', 'card-identities.json'])('rejects drift in %s', async (artifact) => {
    const readFile = fs.readFile;
    vi.spyOn(fs, 'readFile').mockImplementation(async (target, options) => (
      String(target).endsWith(`/opening/${artifact}`) ? '{}\n' : readFile(target, options)
    ));
    await expect(runPromise(assertOpeningArtifactsCurrent())).rejects.toThrow(`/${artifact}`);
  });

  it('rejects a missing projection', async () => {
    const readFile = fs.readFile;
    vi.spyOn(fs, 'readFile').mockImplementation(async (target, options) => {
      if (String(target).endsWith('/opening/card-identities.json')) {
        throw Object.assign(new Error('Missing projection'), { code: 'ENOENT' });
      }
      return readFile(target, options);
    });
    await expect(runPromise(assertOpeningArtifactsCurrent())).rejects.toThrow('/card-identities.json');
  });

  it('does not replace either projection when a declared source cannot be read', async () => {
    const readFile = fs.readFile;
    vi.spyOn(fs, 'readFile').mockImplementation(async (target, options) => {
      if (String(target).endsWith('/cards/5.3.0/source.json')) throw new Error('Missing reviewed source');
      return readFile(target, options);
    });
    const writeFile = vi.spyOn(fs, 'writeFile').mockResolvedValue();
    await expect(runPromise(writeOpeningArtifacts())).rejects.toThrow('Missing reviewed source');
    expect(writeFile).not.toHaveBeenCalled();
  });
});
