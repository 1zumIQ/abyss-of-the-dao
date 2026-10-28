import { WORKSHOP_IMAGE_NAME_MAX_LENGTH } from '@daoyuan/domain/entry-content/kind-content';

import type { EditorEntryKind } from './behavior';
import { blankEntity, entitySummary, nextAvailableWorldbookLocalId } from './entity';

/**
 * Tavern uses the Worldbook memo as its visible label, while Workshop keeps
 * that memo verbatim and projects a separate Draft display name. Keep this
 * derivation beside the import candidate contract so preview and mutation
 * cannot disagree about which candidate produces a valid Draft entry.
 */
export function deriveTavernWorldbookImportDisplayName(comment: string): string {
  const name = comment.trim();
  if (name.length <= WORKSHOP_IMAGE_NAME_MAX_LENGTH) return name;
  // Long memos, including extension-managed metadata, stay verbatim in the
  // Worldbook comment; only the separate display name keeps a whole-code-point
  // prefix that fits the entity name capacity.
  let prefix = '';
  for (const character of name) {
    if (prefix.length + character.length > WORKSHOP_IMAGE_NAME_MAX_LENGTH) break;
    prefix += character;
  }
  return prefix.trimEnd();
}

// Tavern JSON field of each Draft Worldbook field, for import findings.
const WORLD_ENTRY_SOURCE_FIELDS: Readonly<Record<string, string>> = {
  id: 'uid',
  keys: 'key',
  secondary_keys: 'keysecondary',
  comment: 'comment',
  content: 'content',
  constant: 'constant',
  selective: 'selective',
  insertion_order: 'order',
  enabled: 'disable',
  position: 'position',
};

const WORLD_EXTENSION_SOURCE_FIELDS: Readonly<Record<string, string>> = {
  position: 'position',
  exclude_recursion: 'excludeRecursion',
  display_index: 'displayIndex',
  probability: 'probability',
  useProbability: 'useProbability',
  depth: 'depth',
  selectiveLogic: 'selectiveLogic',
  outlet_name: 'outletName',
  group: 'group',
  group_override: 'groupOverride',
  group_weight: 'groupWeight',
  prevent_recursion: 'preventRecursion',
  delay_until_recursion: 'delayUntilRecursion',
  scan_depth: 'scanDepth',
  match_whole_words: 'matchWholeWords',
  use_group_scoring: 'useGroupScoring',
  case_sensitive: 'caseSensitive',
  automation_id: 'automationId',
  role: 'role',
  vectorized: 'vectorized',
  sticky: 'sticky',
  cooldown: 'cooldown',
  delay: 'delay',
  match_persona_description: 'matchPersonaDescription',
  match_character_description: 'matchCharacterDescription',
  match_character_personality: 'matchCharacterPersonality',
  match_character_depth_prompt: 'matchCharacterDepthPrompt',
  match_scenario: 'matchScenario',
  match_creator_notes: 'matchCreatorNotes',
  triggers: 'triggers',
  ignore_budget: 'ignoreBudget',
};

export const worldbookEditorKind: EditorEntryKind<'worldbook'> = {
  requiresScriptEditing: false,
  labelMaxLength: WORKSHOP_IMAGE_NAME_MAX_LENGTH,
  create: (creation) => ({ type: 'worldbook', content: blankEntity(creation) }),
  importCandidate(candidate, { usedLocalIds }) {
    const localId = usedLocalIds.has(candidate.sourceId)
      ? nextAvailableWorldbookLocalId(usedLocalIds)
      : candidate.sourceId;
    usedLocalIds.add(localId);
    return {
      type: 'worldbook',
      content: {
        displayName: deriveTavernWorldbookImportDisplayName(
          candidate.content.worldbook.comment,
        ),
        images: [],
        worldbook: { ...candidate.content.worldbook, id: localId },
      },
    };
  },
  importedEntry: (candidate) => ({
    type: 'worldbook',
    content: {
      displayName: deriveTavernWorldbookImportDisplayName(
        candidate.content.worldbook.comment,
      ),
      images: [],
      worldbook: {
        id: candidate.sourceId,
        ...candidate.content.worldbook,
      },
    },
  }),
  // Tavern's legacy 1 means the same enabled recursion behavior as true. The
  // candidate itself stays intact; only the strict publication check adapts.
  importPublicationEntry(entry) {
    const extensions = entry.content.worldbook.extensions;
    return {
      ...entry,
      content: {
        ...entry.content,
        worldbook: {
          ...entry.content.worldbook,
          extensions: {
            ...extensions,
            delay_until_recursion: extensions.delay_until_recursion === 1
              ? true
              : extensions.delay_until_recursion,
          },
        },
      },
    };
  },
  importSourcePath(path) {
    if (path[0] === 'displayName') return ['comment', ...path.slice(1)];
    if (path[0] !== 'worldbook') return path;
    if (path[1] === 'extensions' && typeof path[2] === 'string') {
      return [WORLD_EXTENSION_SOURCE_FIELDS[path[2]] ?? path[2], ...path.slice(3)];
    }
    if (typeof path[1] === 'string') {
      return [WORLD_ENTRY_SOURCE_FIELDS[path[1]] ?? path[1], ...path.slice(2)];
    }
    return [];
  },
  summary: entitySummary,
};
