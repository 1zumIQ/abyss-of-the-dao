import { describe, expect, it } from 'vitest';
import {
  decodeFrozenBytes,
  safeDecodeFrozenBytes,
} from '@daoyuan/schema/versioned-envelope-testing';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';

import {
  FORTUNE_DESCRIPTIONS_SCHEMA_VERSION,
  MODAL_CHARACTER_ASSET_SCHEMA_VERSION,
  fortuneDescriptionsCodec,
  fortuneDescriptionsPath,
  modalCharacterAssetCodec,
  modalCharacterAssetPath,
  modalAssetsManifestSchema,
  modalLinksAssetCodec,
  modalLinksAssetPath,
  wikiCatalogAssetReferenceSchema,
} from './projection-contracts';

const GENERATED_AT = '2026-07-16T11:36:40.000Z';
const REVISION = `sha256:${'a'.repeat(64)}` as `sha256:${string}`;

describe('Wiki Catalog detail projection contracts', () => {
  it('decodes the retained Fortune descriptions boundary', () => {
    const encoded = fortuneDescriptionsCodec.encode({
      sourceVersion: 'v52',
      generatedAt: GENERATED_AT,
      descriptions: [{ id: 1, description: '大吉' }],
    });

    expect(encoded.schemaVersion).toBe(FORTUNE_DESCRIPTIONS_SCHEMA_VERSION);
    expect(fortuneDescriptionsCodec.decode(encoded)).toEqual(encoded);
    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 2,
      data: encoded.data,
    })).toThrow();
  });

  it('rejects duplicate identities and invalid timestamps', () => {
    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: [
          { id: 1, description: '大吉' },
          { id: 1, description: '重复' },
        ],
      },
    })).toThrow();
    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: 'not-a-date',
        descriptions: [],
      },
    })).toThrow();
  });

  it('decodes the shipped v1 Fortune and v2 modal links asset bytes as frozen literals', () => {
    // Frozen bytes of the shipped CDN asset writers; strictObject key sets are pinned.
    const frozenFortuneDescriptionsV1Json =
      '{"schemaVersion":1,"data":{"sourceVersion":"v52","generatedAt":"2026-07-16T11:36:40.000Z","descriptions":[{"id":1,"description":"大吉"}]}}';
    const frozenModalLinksAssetV2Json =
      '{"schemaVersion":2,"data":{"sourceVersion":"v52","charactersForNavigation":[{"id":2,"name":"林若悠","aliases":["玉灵宫圣女"]}],"loreEntriesForLinks":[{"id":3,"category":"境界体系","title":"炼气期","keys":["炼气期"]}]}}';

    expect(decodeFrozenBytes(fortuneDescriptionsCodec, frozenFortuneDescriptionsV1Json)).toEqual({
      schemaVersion: FORTUNE_DESCRIPTIONS_SCHEMA_VERSION,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: [{ id: 1, description: '大吉' }],
      },
    });
    expect(decodeFrozenBytes(modalLinksAssetCodec, frozenModalLinksAssetV2Json)).toEqual({
      schemaVersion: 2,
      data: {
        sourceVersion: 'v52',
        charactersForNavigation: [{ id: 2, name: '林若悠', aliases: ['玉灵宫圣女'] }],
        loreEntriesForLinks: [{ id: 3, category: '境界体系', title: '炼气期', keys: ['炼气期'] }],
      },
    });
    expect(safeDecodeFrozenBytes(
      modalLinksAssetCodec,
      '{"schemaVersion":3,"data":{"sourceVersion":"v52","charactersForNavigation":[],"loreEntriesForLinks":[]}}',
    ).success).toBe(false);
  });

  it('pins retained detail URLs to their projection revision', () => {
    expect(fortuneDescriptionsPath('v51', REVISION)).toBe(
      `/api/v1/catalog/v51/fortunes/descriptions?revision=${encodeURIComponent(REVISION)}`,
    );
  });

  it('decodes only the current modal character asset envelope', () => {
    const character = {
      id: 2,
      name: '林若悠',
      aliases: ['玉灵宫圣女'],
      enabled: true,
      sourceComment: '人物设定',
      affiliation: '玉灵宫',
      gender: '女' as const,
      world: '仙界' as const,
      realm: '玄仙初期',
      realmTier: '玄仙境' as const,
      rawText: '人物正文',
      images: [],
    };
    const encoded = modalCharacterAssetCodec.encode({
      type: 'wiki',
      sourceVersion: 'v52',
      character,
      versionsWithCharacter: ['v51', 'v52'],
    });

    expect(encoded.schemaVersion).toBe(MODAL_CHARACTER_ASSET_SCHEMA_VERSION);
    expect(modalCharacterAssetCodec.decode(encoded).data.character).toEqual(character);
    expect(() => modalCharacterAssetCodec.decode({
      ...encoded,
      schemaVersion: 5,
    })).toThrow();
    expect(() => modalCharacterAssetCodec.decode({
      ...encoded,
      data: { ...encoded.data, versionsWithCharacter: ['v51'] },
    })).toThrow();

    const { images, ...legacyCharacter } = character;
    void images;
    const legacyData = {
      ...encoded.data,
      character: {
        ...legacyCharacter,
        portraits: { default: [], female: [], special: [] },
      },
    };
    expect(() => modalCharacterAssetCodec.decode({
      schemaVersion: 2,
      data: legacyData,
    })).toThrow();
    expect(() => modalCharacterAssetCodec.decode({
      schemaVersion: 1,
      data: { ...legacyData, generatedAt: GENERATED_AT },
    })).toThrow();
  });

  it('validates compact modal links and pins both assets to content hashes', () => {
    const links = modalLinksAssetCodec.encode({
      sourceVersion: 'v52',
      charactersForNavigation: [{ id: 2, name: '林若悠', aliases: [] }],
      loreEntriesForLinks: [{
        id: 7,
        category: '功法神通',
        title: '空明幻体',
        keys: ['空明幻体'],
      }],
    });

    expect(modalLinksAssetCodec.decode(links)).toEqual(links);
    expect(() => modalLinksAssetCodec.decode({
      schemaVersion: 1,
      data: { ...links.data, generatedAt: GENERATED_AT },
    })).toThrow();
    expect(modalCharacterAssetPath('v52', 2, REVISION)).toBe(
      `/_daoyuan/catalog-modal/v52/characters/2.${'a'.repeat(64)}.json`,
    );
    expect(modalLinksAssetPath('v52', REVISION)).toBe(
      `/_daoyuan/catalog-modal/v52/links.${'a'.repeat(64)}.json`,
    );
    expect(() => modalLinksAssetPath('v52', 'sha256:short')).toThrow();
  });

  it('ties modal asset identity to its fingerprinted pathname', () => {
    const reference = {
      pathname: `/_daoyuan/catalog-modal/v52/links.${'a'.repeat(64)}.json`,
      identity: {
        sourceVersion: 'v52' as const,
        revision: REVISION,
      },
    };
    expect(wikiCatalogAssetReferenceSchema.parse(reference)).toEqual(reference);
    expect(() => wikiCatalogAssetReferenceSchema.parse({
      ...reference,
      pathname: `/_daoyuan/catalog-modal/v52/links.${'b'.repeat(64)}.json`,
    })).toThrow('revision digest');
  });

  it('validates manifest route availability and version asset identities', () => {
    const versions = Object.fromEntries(
      PUBLISHED_VERSION_KEYS.map((version) => {
        const digest = version === 'v53' ? 'b'.repeat(64) : 'a'.repeat(64);
        const reference = {
          pathname: `/_daoyuan/catalog-modal/${version}/links.${digest}.json`,
          identity: {
            sourceVersion: version,
            revision: `sha256:${digest}`,
          },
        };
        return [version, {
          linksAsset: reference,
          characters: version === 'v53'
            ? { 林若悠: { ...reference, pathname: `/_daoyuan/catalog-modal/v53/characters/2.${digest}.json` } }
            : {},
          aliases: version === 'v53' ? { 玉灵宫圣女: '林若悠' } : {},
        }];
      }),
    );
    const manifest = {
      schemaVersion: 2,
      routes: {
        林若悠: { canonicalName: '林若悠', versionsWithCharacter: ['v53'] },
        玉灵宫圣女: { canonicalName: '林若悠', versionsWithCharacter: ['v53'] },
      },
      versions,
    };

    expect(modalAssetsManifestSchema.parse(manifest)).toEqual(manifest);
    expect(() => modalAssetsManifestSchema.parse({
      ...manifest,
      routes: {
        ...manifest.routes,
        林若悠: { canonicalName: '林若悠', versionsWithCharacter: ['v52'] },
      },
    })).toThrow('version route');
  });
});
