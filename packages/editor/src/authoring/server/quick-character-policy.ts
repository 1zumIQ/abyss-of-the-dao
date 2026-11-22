import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import type { ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { quickCharacterEntry } from '@daoyuan/editor/domain/kinds';

function fixedCharacterFields(draft: ReadonlyAuthoringDraftData, allowRelations: boolean) {
  const [entryId, firstEntry] = Object.entries(draft.entries)[0]!;
  const entry = quickCharacterEntry(firstEntry);
  if (!entry) return null;
  return {
    ...draft,
    version: '',
    displayName: '',
    summary: '',
    ...(allowRelations ? { dependencies: {}, conflicts: {} } : {}),
    assets: {},
    entries: {
      [entryId]: {
        ...entry,
        content: {
          ...entry.content,
          injection: null,
          displayName: '',
          images: [],
          worldbook: { ...entry.content.worldbook, keys: [], content: '' },
        },
      },
    },
  };
}

/** All write paths share the same fixed fields while normal image upload remains available. */
export function permitsQuickCharacterUpdate(
  current: ReadonlyAuthoringDraftData,
  proposed: ReadonlyAuthoringDraftData,
  allowRelations = false,
): boolean {
  if (Object.keys(current.entries).length !== 1 || Object.keys(proposed.entries).length !== 1) return false;
  if (Object.values(proposed.assets).some(({ path }) => path === WORKSHOP_DYMOD_COVER_ASSET_PATH)) return false;
  const before = fixedCharacterFields(current, allowRelations);
  const after = fixedCharacterFields(proposed, allowRelations);
  return before !== null && after !== null && requireCanonicalJson(before) === requireCanonicalJson(after);
}
