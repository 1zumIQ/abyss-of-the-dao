import { describe, expect, it } from 'vitest';

import {
  MODAL_ASSET_SCHEMA_VERSION,
  wikiModalAssetCodecV4,
} from '@daoyuan/content/modal/asset';
import {
  modalAssetCodecV4,
  workshopModalAssetCodecV4,
} from './index';

const ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';

/** A thrown ZodError, identified by one issue's path and code. */
const zodIssue = (path: readonly PropertyKey[], code: string) =>
  expect.objectContaining({ issues: expect.arrayContaining([expect.objectContaining({ path, code })]) });

function workshopDocument() {
  return {
    displayName: '云海访客',
    worldbook: {
      id: 1,
      keys: ['云海'],
      secondary_keys: [],
      comment: '角色条目',
      content: '来自 Workshop 的正文。',
      constant: false,
      selective: true,
      insertion_order: 100,
      enabled: true,
      position: 'before_char' as const,
      use_regex: true as const,
      extensions: {
        position: 0,
        exclude_recursion: false,
        display_index: 0,
        probability: 100,
        useProbability: true,
        depth: 4,
        selectiveLogic: 0,
        outlet_name: '',
        group: '',
        group_override: false,
        group_weight: 100,
        prevent_recursion: false,
        delay_until_recursion: true,
        scan_depth: null,
        match_whole_words: null,
        use_group_scoring: false,
        case_sensitive: null,
        automation_id: '',
        role: 0,
        vectorized: false,
        sticky: null,
        cooldown: null,
        delay: null,
        match_persona_description: false,
        match_character_description: false,
        match_character_personality: false,
        match_character_depth_prompt: false,
        match_scenario: false,
        match_creator_notes: false,
        triggers: [],
        ignore_budget: false,
      },
    },
    images: [{
      url: 'https://workshop-content.example/portrait.webp',
      theme: '默认',
      tags: ['角色'],
      comment: '主图',
    }],
  };
}

function wikiData() {
  return {
    type: 'wiki' as const,
    sourceVersion: 'v53' as const,
    versionsWithCharacter: ['v52' as const, 'v53' as const],
    character: {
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
    },
  };
}

describe('ModalAsset v4', () => {
  it('encodes both discriminated surface branches under one current envelope', () => {
    const wiki = modalAssetCodecV4.encode(wikiData());
    const workshop = modalAssetCodecV4.encode({
      type: 'workshop',
      packageId: 'dlc:daoyuan.cloud_guest',
      version: '1.2.0',
      entryId: ENTRY_ID,
      entryType: 'character',
      document: workshopDocument(),
    });

    expect(wiki.schemaVersion).toBe(MODAL_ASSET_SCHEMA_VERSION);
    expect(modalAssetCodecV4.decode(wiki).data.type).toBe('wiki');
    expect(modalAssetCodecV4.decode(workshop).data.type).toBe('workshop');
    expect(workshopModalAssetCodecV4.decode(workshop).data.document.displayName)
      .toBe('云海访客');
  });

  it('keeps branch readers and schema lineage fail closed', () => {
    const wiki = modalAssetCodecV4.encode(wikiData());
    const workshop = modalAssetCodecV4.encode({
      type: 'workshop',
      packageId: 'dlc:daoyuan.cloud_guest',
      version: '1.2.0',
      entryId: ENTRY_ID,
      entryType: 'worldbook',
      document: workshopDocument(),
    });

    expect(() => workshopModalAssetCodecV4.decode(wiki)).toThrow(zodIssue(['data', 'type'], 'invalid_value'));
    expect(() => wikiModalAssetCodecV4.decode(workshop)).toThrow(zodIssue(['data', 'type'], 'invalid_value'));
    expect(() => modalAssetCodecV4.decode({ ...wiki, schemaVersion: 3 })).toThrow(zodIssue(['schemaVersion'], 'invalid_value'));
    expect(() => modalAssetCodecV4.decode({ ...wiki, schemaVersion: 5 })).toThrow(zodIssue(['schemaVersion'], 'invalid_value'));
    expect(() => modalAssetCodecV4.decode({
      ...workshop,
      data: { ...workshop.data, entryType: 'regex' },
    })).toThrow(zodIssue(['data', 'entryType'], 'invalid_value'));
    expect(modalAssetCodecV4.decode({
      ...workshop,
      data: { ...workshop.data, unexpected: true },
    }).data).not.toHaveProperty('unexpected');
  });

  it('carries optional paired image dimensions on the workshop branch only', () => {
    const document = workshopDocument();
    const withDimensions = {
      ...document,
      images: [{ ...document.images[0]!, width: 800, height: 1200 }],
    };
    const encoded = modalAssetCodecV4.encode({
      type: 'workshop',
      packageId: 'dlc:daoyuan.cloud_guest',
      version: '1.2.0',
      entryId: ENTRY_ID,
      entryType: 'character',
      document: withDimensions,
    });

    const decoded = workshopModalAssetCodecV4.decode(encoded).data.document.images[0];
    expect(decoded).toMatchObject({ width: 800, height: 1200 });

    const halfPair = {
      ...encoded,
      data: {
        ...encoded.data,
        document: {
          ...withDimensions,
          images: [{ ...withDimensions.images[0]!, height: undefined }],
        },
      },
    };
    expect(() => modalAssetCodecV4.decode(halfPair)).toThrow(zodIssue(['data', 'document', 'images', 0], 'custom'));

    const outOfRange = {
      ...encoded,
      data: {
        ...encoded.data,
        document: {
          ...withDimensions,
          images: [{ ...withDimensions.images[0]!, width: 0 }],
        },
      },
    };
    expect(() => modalAssetCodecV4.decode(outOfRange)).toThrow(zodIssue(['data', 'document', 'images', 0, 'width'], 'too_small'));
  });
});
