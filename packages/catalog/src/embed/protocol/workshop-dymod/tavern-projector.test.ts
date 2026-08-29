import { describe, expect, it } from 'vitest';

import type {
  WorkshopDymodRegexEntryV1,
  WorkshopDymodWorldbookEntryV1,
} from './contracts';
import {
  projectWorkshopDymodRegexToTavernV1,
  projectWorkshopDymodWorldbookToTavernV1,
} from './tavern-projector';

const marker = '[MOD][Example][1.0.0][mod:example#aaaaaaaaaaaaaaaa]'
  + '[entry_01890d57-02d8-7cc1-98a1-123456789abc]';

function worldbook(): WorkshopDymodWorldbookEntryV1 {
  return {
    id: 1,
    keys: ['example'],
    secondary_keys: [],
    comment: 'Example',
    content: 'Content',
    constant: false,
    selective: true,
    insertion_order: 100,
    enabled: true,
    position: 'before_char',
    use_regex: true,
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
  };
}

function regex(): WorkshopDymodRegexEntryV1 {
  return {
    id: '550e8400-e29b-41d4-a716-446655440000',
    scriptName: 'Example',
    disabled: false,
    runOnEdit: false,
    findRegex: '/example/gu',
    trimStrings: [],
    replaceString: 'replacement',
    placement: [1, 2],
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
    markdownOnly: false,
    promptOnly: false,
  };
}

describe('Workshop DYM Tavern projection', () => {
  it('preserves every field available in the normalized Tavern API', () => {
    expect(projectWorkshopDymodWorldbookToTavernV1(
      worldbook(),
      marker,
      false,
    )).toMatchObject({
      name: marker,
      enabled: false,
      recursion: { delayUntil: 1 },
    });
    expect(projectWorkshopDymodRegexToTavernV1(
      regex(),
      marker,
      '123e4567-e89b-42d3-a456-426614174000',
      true,
    )).toMatchObject({
      scriptName: marker,
      enabled: true,
      source: { userInput: true, aiOutput: true },
    });
  });

  it('ignores lossless display indexes when projecting Tavern behavior', () => {
    const source = worldbook();
    source.extensions.display_index = 12;

    expect(projectWorkshopDymodWorldbookToTavernV1(
      source,
      marker,
      true,
    )).toEqual(projectWorkshopDymodWorldbookToTavernV1(
      worldbook(),
      marker,
      true,
    ));
  });

  it('fails closed for Worldbook settings absent from the baseline API', () => {
    const source = worldbook();
    source.extensions.group = 'weighted-group';
    expect(() => projectWorkshopDymodWorldbookToTavernV1(
      source,
      marker,
      true,
    )).toThrow('unavailable in the supported Tavern API');
  });

  it('fails closed for Regex substitution modes absent from the baseline API', () => {
    const source = regex();
    source.substituteRegex = 2;
    expect(() => projectWorkshopDymodRegexToTavernV1(
      source,
      marker,
      source.id,
      true,
    )).toThrow('unavailable in the supported Tavern API');
  });
});
