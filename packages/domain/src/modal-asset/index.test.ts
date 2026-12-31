import { describe, expect, it } from 'vitest';

import { workshopModalAssetCodecV4 } from './index';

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

describe('ModalAsset v4', () => {
  it('encodes an entry under its shipped envelope version', () => {
    const workshop = workshopModalAssetCodecV4.encode({
      type: 'workshop',
      packageId: 'dlc:daoyuan.cloud_guest',
      version: '1.2.0',
      entryId: ENTRY_ID,
      entryType: 'character',
      document: workshopDocument(),
    });

    expect(workshop.schemaVersion).toBe(4);
    expect(workshopModalAssetCodecV4.decode(workshop).data.document.displayName)
      .toBe('云海访客');
  });

  it('keeps its reader and schema lineage fail closed', () => {
    const workshop = workshopModalAssetCodecV4.encode({
      type: 'workshop',
      packageId: 'dlc:daoyuan.cloud_guest',
      version: '1.2.0',
      entryId: ENTRY_ID,
      entryType: 'worldbook',
      document: workshopDocument(),
    });

    expect(() => workshopModalAssetCodecV4.decode({ ...workshop, data: { ...workshop.data, type: 'wiki' } })).toThrow(zodIssue(['data', 'type'], 'invalid_value'));
    expect(() => workshopModalAssetCodecV4.decode({ ...workshop, schemaVersion: 3 })).toThrow(zodIssue(['schemaVersion'], 'invalid_value'));
    expect(() => workshopModalAssetCodecV4.decode({ ...workshop, schemaVersion: 5 })).toThrow(zodIssue(['schemaVersion'], 'invalid_value'));
    expect(() => workshopModalAssetCodecV4.decode({
      ...workshop,
      data: { ...workshop.data, entryType: 'regex' },
    })).toThrow(zodIssue(['data', 'entryType'], 'invalid_value'));
    expect(workshopModalAssetCodecV4.decode({
      ...workshop,
      data: { ...workshop.data, unexpected: true },
    }).data).not.toHaveProperty('unexpected');
  });

  it('carries optional paired image dimensions', () => {
    const document = workshopDocument();
    const withDimensions = {
      ...document,
      images: [{ ...document.images[0]!, width: 800, height: 1200 }],
    };
    const encoded = workshopModalAssetCodecV4.encode({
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
    expect(() => workshopModalAssetCodecV4.decode(halfPair)).toThrow(zodIssue(['data', 'document', 'images', 0], 'custom'));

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
    expect(() => workshopModalAssetCodecV4.decode(outOfRange)).toThrow(zodIssue(['data', 'document', 'images', 0, 'width'], 'too_small'));
  });
});
