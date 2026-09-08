import {
  authoringDraftDataSchemaV2,
  type AuthoringDraftDataV2,
} from '@/modules/content/domain';

export const WORKSHOP_INITIAL_RELEASE_VERSION = '1.0.0' as const;

export function createBlankAuthoringDraft(displayName: string): AuthoringDraftDataV2 {
  return authoringDraftDataSchemaV2.parse({
    version: WORKSHOP_INITIAL_RELEASE_VERSION,
    displayName,
    summary: '',
    tags: [],
    dependencies: {},
    conflicts: {},
    entries: {},
    openingPresets: {},
    ordering: {
      worldbookOrder: [],
      regexOrder: [],
      styleOrder: [],
      openingPresetOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
}
