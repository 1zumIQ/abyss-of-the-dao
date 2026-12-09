import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';

import { MODAL_ASSET_SCHEMA_VERSION, wikiModalAssetCodecV4 } from './index';

const character = {
  id: 2,
  name: '林若悠',
  aliases: [],
  enabled: true,
  sourceComment: '',
  affiliation: '',
  gender: '女',
  world: '仙界',
  realm: '',
  realmTier: '未知',
  rawText: '',
  images: [],
};

describe('Wiki modal asset availability', () => {
  it('decodes exactly when the versions listing the character are distinct and include its source version', () => {
    const versionArb = fc.constantFrom(...PUBLISHED_VERSION_KEYS);
    fc.assert(
      fc.property(versionArb, fc.array(versionArb, { maxLength: PUBLISHED_VERSION_KEYS.length + 1 }), (sourceVersion, versionsWithCharacter) => {
        const decoded = wikiModalAssetCodecV4.safeDecode({
          schemaVersion: MODAL_ASSET_SCHEMA_VERSION,
          data: { type: 'wiki', sourceVersion, character, versionsWithCharacter },
        });
        const distinct = new Set(versionsWithCharacter).size === versionsWithCharacter.length;
        expect(decoded.success).toBe(distinct && versionsWithCharacter.includes(sourceVersion));
      }),
      { numRuns: 200, seed: 20261239 },
    );
  });
});
