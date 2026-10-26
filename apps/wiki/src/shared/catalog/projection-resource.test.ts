import { describe, expect, it } from 'vitest';

import {
  modalLinksAssetCodec,
} from '@/shared/catalog/projection-contracts';
import {
  createWikiCatalogProjectionResource,
} from './projection-resource';

const baseData = {
  sourceVersion: 'v53' as const,
  charactersForNavigation: [
    { id: 7, name: '幽悦', aliases: ['尸魔宗宗主'] },
  ],
  loreEntriesForLinks: [
    { id: 3, category: '境界体系' as const, title: '境界', keys: ['修为'] },
  ],
};

describe('createWikiCatalogProjectionResource', () => {
  it('derives a revision that changes with asset content', () => {
    const base = createWikiCatalogProjectionResource(modalLinksAssetCodec, baseData);
    const changed = createWikiCatalogProjectionResource(modalLinksAssetCodec, {
      ...baseData,
      charactersForNavigation: [
        { id: 7, name: '幽悦（改）', aliases: ['尸魔宗宗主'] },
      ],
    });

    expect(changed.revision).not.toBe(base.revision);
  });

  it('keeps the revision stable across identical rebuilds and rejects generatedAt-bearing data', () => {
    const base = createWikiCatalogProjectionResource(modalLinksAssetCodec, baseData);
    const rebuilt = createWikiCatalogProjectionResource(modalLinksAssetCodec, baseData);

    expect(rebuilt.revision).toBe(base.revision);
    // The strict asset contract is content-addressed: generatedAt cannot even
    // be encoded into either asset codec, so it can never churn a revision.
    expect(() => createWikiCatalogProjectionResource(modalLinksAssetCodec, {
      ...baseData,
      generatedAt: '2026-08-11T03:40:52.000Z',
    } as typeof baseData)).toThrow(/generatedAt/u);
  });
});
