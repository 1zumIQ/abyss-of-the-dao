import type { DraftWorldbookEntityV1 } from '@daoyuan/domain/entry-content/draft-content';

// Element IDs of the entry forms' fields, by body path, for issue navigation.

const worldbookFieldSuffix = {
  keys: 'keys',
  secondary_keys: 'secondary-keys',
  comment: 'comment',
  content: 'content',
  enabled: 'enabled',
  constant: 'constant',
  selective: 'selective',
  insertion_order: 'order',
  position: 'position',
} as const;

const worldbookExtensionFieldSuffix = {
  position: 'position',
  display_index: 'display-index',
  probability: 'probability',
  useProbability: 'use-probability',
  depth: 'depth',
  selectiveLogic: 'selective-logic',
  outlet_name: 'outlet',
  group: 'group',
  group_override: 'group-override',
  group_weight: 'group-weight',
  prevent_recursion: 'prevent-recursion',
  delay_until_recursion: 'delay-recursion',
  scan_depth: 'scan-depth',
  match_whole_words: 'whole-words',
  use_group_scoring: 'group-scoring',
  case_sensitive: 'case-sensitive',
  automation_id: 'automation',
  role: 'role',
  vectorized: 'vectorized',
  sticky: 'sticky',
  cooldown: 'cooldown',
  delay: 'delay',
  exclude_recursion: 'exclude-recursion',
  ignore_budget: 'ignore-budget',
  match_persona_description: 'match-persona',
  match_character_description: 'match-character-description',
  match_character_personality: 'match-character-personality',
  match_character_depth_prompt: 'match-character-depth',
  match_scenario: 'match-scenario',
  match_creator_notes: 'match-notes',
} as const;

function mappedFieldId(
  prefix: string,
  key: string | undefined,
  mapping: Readonly<Record<string, string>>,
): string | null {
  const suffix = key ? mapping[key] : undefined;
  return suffix ? `${prefix}-${suffix}` : null;
}

function worldbookFieldId(
  prefix: string,
  path: readonly string[],
  content: DraftWorldbookEntityV1['worldbook'],
): string | null {
  if (path[0] === 'extensions') {
    if (path[1] === 'triggers' && path[2]) {
      const index = Number(path[2]);
      const trigger = Number.isSafeInteger(index) ? content.extensions.triggers[index] : path[2];
      return trigger ? `${prefix}-trigger-${trigger}` : null;
    }
    return mappedFieldId(prefix, path[1], worldbookExtensionFieldSuffix);
  }
  return mappedFieldId(prefix, path[0], worldbookFieldSuffix);
}

/** Field IDs of Worldbook and Character entries: name, images and Worldbook fields. */
export function entityFieldId(
  prefix: string,
  path: readonly string[],
  content: Pick<DraftWorldbookEntityV1, 'worldbook'>,
): string | null {
  if (path[0] === 'displayName') return `${prefix}-display-name`;
  if (path[0] === 'images' && /^\d+$/u.test(path[1] ?? '')) {
    const field = path[2] ?? 'assetId';
    return `${prefix}-image-${path[1]}-${field}`;
  }
  if (path[0] === 'worldbook') {
    return worldbookFieldId(
      `${prefix}-worldbook`,
      path.slice(1),
      content.worldbook,
    );
  }
  return null;
}
