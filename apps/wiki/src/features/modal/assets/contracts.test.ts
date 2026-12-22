import { MODAL_ASSET_SCHEMA_VERSION } from '@daoyuan/content/modal/asset';
import { describe, expect, it } from 'vitest';
import {
  decodeFrozenBytes,
  safeDecodeFrozenBytes,
} from '@daoyuan/schema/versioned-envelope-testing';

import {
  modalCharacterAssetCodec,
  modalLinksAssetCodec,
  publishedModalCharacterAssetPath,
  publishedModalLinksAssetPath,
} from './contracts';

const GENERATED_AT = '2026-07-16T11:36:40.000Z';
const REVISION = `sha256:${'a'.repeat(64)}` as `sha256:${string}`;

describe('Wiki Modal asset contracts', () => {
  it('decodes the shipped v2 modal links asset bytes as frozen literals', () => {
    // Frozen bytes of the shipped CDN asset writers; strictObject key sets are pinned.
    const frozenModalLinksAssetV2Json =
      '{"schemaVersion":2,"data":{"sourceVersion":"v52","charactersForNavigation":[{"id":2,"name":"林若悠","aliases":["玉灵宫圣女"]}],"loreEntriesForLinks":[{"id":3,"category":"境界体系","title":"炼气期","keys":["炼气期"]}]}}';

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

    expect(encoded.schemaVersion).toBe(MODAL_ASSET_SCHEMA_VERSION);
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

  it('validates compact modal links', () => {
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
    expect(() => publishedModalLinksAssetPath('c'.repeat(64), 'v52', 'sha256:short')).toThrow();
  });

  it('names builtin characters by digest and links by Dataset manifest', () => {
    const pin = 'c'.repeat(64);
    const character = publishedModalCharacterAssetPath('v52', 2, REVISION);
    const links = publishedModalLinksAssetPath(pin, 'v52', REVISION);
    expect(character).toBe(`/api/v1/catalog/modal/builtin-characters/v52/2.${'a'.repeat(64)}.json`);
    expect(links).toBe(`/api/v1/catalog/modal/links/${pin}/v52.${'a'.repeat(64)}.json`);
    expect(() => publishedModalLinksAssetPath('latest', 'v52', REVISION)).toThrow();
    expect(() => publishedModalCharacterAssetPath('v52', -1, REVISION)).toThrow();
  });
});
