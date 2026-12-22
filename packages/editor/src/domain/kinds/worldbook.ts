import { truncateCodePoints } from '@daoyuan/schema/text';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import type { draftWorldbookEntrySchemaV1 } from '@daoyuan/domain/entry-content/draft-content';
import type { z } from 'zod';

import type { EditorEntryKind } from './behavior';
import { blankEntity, entitySummary, nextAvailableWorldbookLocalId } from './entity';

/**
 * Tavern uses the Worldbook memo as its visible label, while Workshop keeps
 * that memo verbatim and projects a separate Draft display name. Keep this
 * derivation beside the import candidate contract so preview and mutation
 * cannot disagree about which candidate produces a valid Draft entry.
 */
export function deriveTavernWorldbookImportDisplayName(comment: string): string {
  return truncateCodePoints(comment.trim(), IMAGE_NAME_MAX_LENGTH).trimEnd();
}

type WorldbookDraft = z.output<typeof draftWorldbookEntrySchemaV1>;

// Tavern JSON field of each Draft Worldbook field, for import findings. The
// importer sets `use_regex` itself, so it has no source.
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
} satisfies Record<Exclude<keyof WorldbookDraft, 'use_regex' | 'extensions'>, string>;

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
} satisfies Record<keyof WorldbookDraft['extensions'], string>;

export const worldbookEditorKind: EditorEntryKind<'worldbook'> = {
  requiresScriptEditing: false,
  labelMaxLength: IMAGE_NAME_MAX_LENGTH,
  create: (creation) => ({ type: 'worldbook', operation: 'add', content: blankEntity(creation) }),
  importCandidate(candidate, { usedLocalIds }) {
    const localId = usedLocalIds.has(candidate.sourceId)
      ? nextAvailableWorldbookLocalId(usedLocalIds)
      : candidate.sourceId;
    usedLocalIds.add(localId);
    return {
      type: 'worldbook',
      operation: 'add',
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
    operation: 'add',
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
