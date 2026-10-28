import type { WorkshopDymodWorldbookEntryV1 } from '@daoyuan/domain/dymod/contracts';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import type { PackageIdentityV1 } from '../manifest';

/**
 * The current entry-content version, for fixtures that build current models
 * without testing versions. Tests of version behavior spell their versions.
 */
export const dymodTestContentVersion = CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION;

/** A valid published MOD identity for tests. */
export function createDymodTestPackage(): PackageIdentityV1 {
  const publisherId = `pub_v1_${'a'.repeat(32)}`;
  const name = `${publisherId}.snow`;
  return {
    type: 'mod',
    id: `mod:${name}`,
    name,
    version: '1.0.0',
    displayName: 'Snow',
    publisherId,
  };
}

export function createDymodTestWorldbook(): WorkshopDymodWorldbookEntryV1 {
  return {
    id: 7,
    keys: [],
    secondary_keys: [],
    comment: '',
    content: 'Snow falls over DaoYuan.',
    constant: false,
    selective: false,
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
      delay_until_recursion: false,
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
