import { draftWorldbookEntitySchemaV1 } from '@daoyuan/domain/entry-content/draft-content';
import type { ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';

import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import { isWorkshopEntityAddition } from '@daoyuan/domain/entry-content/facts';
import type { EditorEntryCreation } from './behavior';

/** The extensions of a new worldbook entry; the Advanced panel counts a setting as changed against these. */
export function blankWorldbookExtensions() {
  return {
    position: 1,
    exclude_recursion: true,
    display_index: 0,
    probability: 100,
    useProbability: true,
    depth: 4,
    selectiveLogic: 0,
    outlet_name: '',
    group: '',
    group_override: false,
    group_weight: 100,
    prevent_recursion: true,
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
  };
}

function blankWorldbook(localId: number, label: string) {
  return {
    id: localId,
    keys: [],
    secondary_keys: [],
    comment: label,
    content: '',
    constant: false,
    selective: false,
    insertion_order: 100,
    enabled: true,
    position: 'after_char' as const,
    use_regex: true as const,
    extensions: blankWorldbookExtensions(),
  };
}

function nextWorldbookLocalId(draft: ReadonlyAuthoringDraftData): number {
  const ids = Object.values(draft.entries).flatMap((entry) => (
    isWorkshopEntityAddition(entry) ? [entry.content.worldbook.id] : []
  ));
  const nextId = ids.length === 0 ? 0 : Math.max(...ids) + 1;
  return Number.isSafeInteger(nextId) ? nextId : nextAvailableWorldbookLocalId(new Set(ids));
}

export function nextAvailableWorldbookLocalId(usedIds: ReadonlySet<number | string>): number {
  let candidate = 0;
  while (usedIds.has(candidate)) candidate += 1;
  if (!Number.isSafeInteger(candidate)) {
    throw new WorkshopAuthoringError(
      'ENTRY_IDENTITY_CHANGED',
      'No Workshop Worldbook identity is available',
    );
  }
  return candidate;
}

/** Worldbook and Character entries share the entity template. */
export function blankEntity({ current, label }: EditorEntryCreation) {
  return {
    displayName: label,
    worldbook: blankWorldbook(nextWorldbookLocalId(current), label),
    images: [],
  };
}

/** Entity summaries carry the Worldbook numeric UID and the entity name. */
export const entitySummary = Object.freeze({
  localId: draftWorldbookEntitySchemaV1.shape.worldbook.shape.id,
  label: draftWorldbookEntitySchemaV1.shape.displayName,
  localIdPath: ['content', 'worldbook', 'id'],
  labelPath: ['content', 'displayName'],
});
