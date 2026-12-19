import type { WorkshopDymodWorldbookEntryV1 } from '@daoyuan/domain/dymod/contracts';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, type WorkshopEntryContent } from '@daoyuan/domain/entry-content';
import type { DymodManifestV1, PackageIdentityV1 } from '../manifest';

/**
 * The current entry-content version, for fixtures that build current models
 * without testing versions. Tests of version behavior spell their versions.
 */
export const dymodTestContentVersion = CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION;

// Fixed signed example from the text patch specification. Keep its bytes
// independent of the diff generator and hash implementation under test.
export const testTextBody = 'Ascension\nSurvive three trials.\nGain five years of life.\n';
export const testTextBaseHash = 'sha256:de63cb9b8e08f9808610b39b8d5632737d816110532b75aafeeafc1e900d7834';
export function createTestTextPatch(baseVersion: string) {
  return { baseVersion, baseHash: testTextBaseHash, diff: '@@ -1 +1 @@\n-Ascension\n+Awakening\n' };
}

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

export function createDymodTestManifestV1(): DymodManifestV1 {
  const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
  return {
    schemaVersion: 1,
    payload: {
      package: createDymodTestPackage(),
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: {},
      entries: {
        [entryId]: {
          type: 'worldbook',
          path: `worldbooks/${entryId}.json`,
          defaultEnabled: true,
        },
      },
      ordering: {
        worldbookOrder: [entryId],
        regexOrder: [],
        styleOrder: [],
      },
      files: [{
        path: `worldbooks/${entryId}.json`,
        sha256: 'b'.repeat(64),
        byteLength: 12,
      }],
      assets: {},
      blobs: [],
    },
    signature: {
      algorithm: 'Ed25519',
      keyId: 'workshop-v1',
      value: 'A'.repeat(86),
    },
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

/** A native Regex and the built-in target shared by authoring API, UI tool and mutation tests. */
export function createTestReplacementRegex() {
  const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.workshop_slot_1' } as const;
  const regexContent: WorkshopEntryContent<'regex'> = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    scriptName: 'Workshop slot 1',
    disabled: true,
    runOnEdit: false,
    findRegex: '/a/g',
    trimStrings: [],
    replaceString: 'b',
    placement: [2],
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
    markdownOnly: false,
    promptOnly: false,
  };
  return { target, regexContent };
}
