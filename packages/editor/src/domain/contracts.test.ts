import { describe, expect, it } from 'vitest';

import {
  workshopAuthoringErrorPresentation,
  workshopDraftStyleLocatorSchema,
} from './contracts';

describe('authoring error presentation', () => {
  it.each([
    [404, ['DRAFT_NOT_FOUND', 'ENTRY_NOT_FOUND', 'STYLE_NOT_FOUND', 'ASSET_NOT_FOUND', 'PACKAGE_NOT_FOUND']],
    [409, ['DRAFT_NOT_EDITABLE', 'DRAFT_REVISION_CONFLICT', 'ENTRY_IDENTITY_CHANGED', 'STYLE_PATH_CONFLICT', 'ASSET_PATH_CONFLICT', 'PACKAGE_RELEASE_NOT_FOUND', 'PACKAGE_WORKFLOW_ACTIVE', 'PACKAGE_ALREADY_PUBLISHED', 'PACKAGE_SLUG_CONFLICT', 'CREATE_REQUEST_CONFLICT']],
    [422, ['ENTRY_CONVERSION_INVALID', 'ENTRY_ORDER_INVALID', 'RELATION_TARGET_UNAVAILABLE', 'STYLE_ORDER_INVALID']],
    [413, ['AUTHORING_SECTION_TOO_LARGE', 'MUTABLE_DRAFT_QUOTA_EXCEEDED']],
    [503, ['DRAFT_DATA_INVALID', 'PACKAGE_RELEASE_DATA_INVALID', 'PROFILE_USAGE_NOT_FOUND']],
  ] as const)('answers domain failures with HTTP status %i', (status, codes) => {
    for (const code of codes) expect(workshopAuthoringErrorPresentation[code].status).toBe(status);
  });
});

describe('Draft style route locator', () => {
  it('addresses a lowercase CSS file name as its package style path', () => {
    const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
    expect(workshopDraftStyleLocatorSchema.parse({ draftId, styleName: 'theme.css' }))
      .toEqual({ draftId, path: 'assets/theme.css' });
    expect(workshopDraftStyleLocatorSchema.safeParse({ draftId, styleName: 'Theme.css' }).success).toBe(false);
  });
});
