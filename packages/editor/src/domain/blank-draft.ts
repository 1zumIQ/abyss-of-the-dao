import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  normalizeWorkshopEntryOrdering,
} from '@daoyuan/domain/entry-content';
import {
  authoringDraftDataSchema,
  type AuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';

export const WORKSHOP_INITIAL_RELEASE_VERSION = '1.0.0' as const;

export function createBlankAuthoringDraft(displayName: string): AuthoringDraftData {
  return authoringDraftDataSchema.parse({
    version: WORKSHOP_INITIAL_RELEASE_VERSION,
    displayName,
    summary: '',
    tags: [],
    dependencies: {},
    conflicts: {},
    contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
    entries: {},
    openingPresets: {},
    ordering: normalizeWorkshopEntryOrdering({ styleOrder: [], openingPresetOrder: [] }),
    readme: null,
    styles: {},
    assets: {},
  });
}
