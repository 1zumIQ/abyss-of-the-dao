import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from 'vitest';

import {
  modalCharacterAssetCodec,
  modalLinksAssetCodec,
} from '@/modules/catalog/client-data/domain';
import { generateModalCatalogAssets } from './modal-assets';

describe('modal Catalog asset generation', () => {
  it('derives deterministic manifest references from the generated asset set', async () => {
    const first = await generateModalCatalogAssets();
    const second = await generateModalCatalogAssets();
    const assets = new Map(first.assets.map((asset) => [asset.pathname, asset.body]));

    expect(canonicalizeJson(first.manifest)).toBe(canonicalizeJson(second.manifest));
    for (const bucket of Object.values(first.manifest.versions)) {
      expect(assets.has(bucket.linksAsset.pathname)).toBe(true);
      for (const reference of Object.values(bucket.characters)) {
        expect(assets.has(reference.pathname)).toBe(true);
      }
    }

    const characterReference = first.manifest.versions.v53.characters['林若悠'];
    if (!characterReference) throw new Error('Missing generated modal character');
    const characterBody = assets.get(characterReference.pathname);
    const linksReference = first.manifest.versions.v53.linksAsset;
    const linksBody = assets.get(linksReference.pathname);
    if (!characterBody || !linksBody) throw new Error('Missing generated modal assets');
    const character = modalCharacterAssetCodec.decodeJson(characterBody).data;
    const links = modalLinksAssetCodec.decodeJson(linksBody).data;

    expect(character.generatedAt).toBe(characterReference.identity.generatedAt);
    expect(character.sourceVersion).toBe(characterReference.identity.sourceVersion);
    expect(links.generatedAt).toBe(linksReference.identity.generatedAt);
    expect(links.sourceVersion).toBe(linksReference.identity.sourceVersion);
  });
});
