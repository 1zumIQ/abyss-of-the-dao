import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { WORKSHOP_COVER_ASSET_PATH } from '@daoyuan/domain/assets/contracts';
import type { ReadonlyAuthoringDraftDataV2 } from '@daoyuan/domain/mod-content/draft';

function fixedCharacterFields(draft: ReadonlyAuthoringDraftDataV2) {
  const [entryId, entry] = Object.entries(draft.entries)[0]!;
  if (entry.type !== 'character') return null;
  return {
    ...draft,
    version: '',
    displayName: '',
    summary: '',
    assets: {},
    entries: {
      [entryId]: {
        ...entry,
        content: {
          ...entry.content,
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
  current: ReadonlyAuthoringDraftDataV2,
  proposed: ReadonlyAuthoringDraftDataV2,
): boolean {
  if (Object.keys(current.entries).length !== 1 || Object.keys(proposed.entries).length !== 1) return false;
  if (Object.values(proposed.assets).some(({ path }) => path === WORKSHOP_COVER_ASSET_PATH)) return false;
  const before = fixedCharacterFields(current);
  const after = fixedCharacterFields(proposed);
  return before !== null && after !== null && requireCanonicalJson(before) === requireCanonicalJson(after);
}
