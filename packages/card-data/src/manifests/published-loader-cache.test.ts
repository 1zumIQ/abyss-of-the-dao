import { describe, expect, it } from 'vitest';

import { createPublishedCardManifestLoader } from './loader';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from '@daoyuan/domain/card-manifest/testing/v52-partial-manifest';

describe('published CardManifest loader cache', () => {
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
