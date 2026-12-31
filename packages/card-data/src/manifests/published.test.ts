import { describe, expect, it, vi } from 'vitest';

import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from '@daoyuan/domain/card-manifest/testing/v52-partial-manifest';

vi.mock('./published-loaders', () => ({
  publishedCardManifestSources: { '5.2.0': async () => V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE },
}));

describe('verified card core', () => {
  it('rejects a v1 manifest whose components hold but whose character-pool targets are missing', async () => {
    const { loadPublishedCardManifestSnapshot, loadVerifiedCardCoreSnapshot } = await import('./published');
    await expect(loadPublishedCardManifestSnapshot('5.2.0')).resolves.toMatchObject({
      card: { coreVersion: '5.2.0' },
    });
    await expect(loadVerifiedCardCoreSnapshot('5.2.0')).rejects.toThrow(/Character-pool target/u);
  });
});
