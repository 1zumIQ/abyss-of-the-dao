import {
  authoringDraftDataSchemaV1,
  type AuthoringDraftDataV1,
} from '@/modules/content/domain';

export const WORKSHOP_INITIAL_RELEASE_VERSION = '1.0.0' as const;

export function createBlankAuthoringDraft(displayName: string): AuthoringDraftDataV1 {
  return authoringDraftDataSchemaV1.parse({
    version: WORKSHOP_INITIAL_RELEASE_VERSION,
    displayName,
    summary: '',
    tags: [],
    dependencies: {},
    conflicts: {},
    entries: {},
    ordering: {
      worldbookOrder: [],
      regexOrder: [],
      styleOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
}
