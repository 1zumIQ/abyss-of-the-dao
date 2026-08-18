import { describe, expect, it, vi } from 'vitest';

import { createPublishedCardManifestLoader } from './loader';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from './testing/v52-partial-manifest.fixture';

describe('published CardManifest loader cache', () => {
  it('snapshots the registry instead of observing later caller mutations', async () => {
    const originalSource = vi.fn(async () => V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE);
    const replacementSource = vi.fn(async () => ({
      ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
      schemaVersion: 3,
    }));
    const sources: Record<string, () => unknown | Promise<unknown>> = {
      '5.2.0': originalSource,
    };
    const loader = createPublishedCardManifestLoader(sources);

    sources['5.2.0'] = replacementSource;
    sources['5.1.0'] = originalSource;

    expect(loader.coreVersions).toEqual(['5.2.0']);
    expect(loader.has('5.1.0')).toBe(false);
    await expect(loader.load('5.2.0')).resolves.toEqual(
      V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data,
    );
    expect(originalSource).toHaveBeenCalledTimes(1);
    expect(replacementSource).not.toHaveBeenCalled();
  });

  it('caches one deeply immutable snapshot per core version', async () => {
    const loader = createPublishedCardManifestLoader({
      '5.2.0': async () => V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
    });

    const first = await loader.loadSnapshot('5.2.0');
    expect(await loader.loadSnapshot('5.2.0')).toBe(first);
    expect(Object.isFrozen(first.manifest)).toBe(true);
    expect(Object.isFrozen(first.manifest.components[1]!.dependencies)).toBe(true);
  });
});
