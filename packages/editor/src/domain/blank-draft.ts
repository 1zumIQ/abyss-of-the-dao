import {
  authoringDraftDataSchemaV3,
  type AuthoringDraftDataV3,
} from '@daoyuan/domain/mod-content';

export const WORKSHOP_INITIAL_RELEASE_VERSION = '1.0.0' as const;

export function createBlankAuthoringDraft(displayName: string): AuthoringDraftDataV3 {
  return authoringDraftDataSchemaV3.parse({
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
      scriptOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
}
