import { describe, expect, it } from '@jest/globals';

import {
  createPackageDraftInputSchema,
  saveAuthoringDraftInputSchema,
  workshopPackageSlugSchema,
} from './contracts';

const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const draft = {
  version: '',
  displayName: '',
  summary: '',
  dependencies: {},
  conflicts: {},
  entries: {},
  ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [] },
  readme: null,
  styles: {},
  assets: {},
};

describe('authoring persistence contracts', () => {
  it('accepts canonical package slugs only', () => {
    expect(workshopPackageSlugSchema.safeParse('snow_theme').success).toBe(true);
    for (const value of ['Snow', 'snow-theme', '_snow', 'snow__theme']) {
      expect(workshopPackageSlugSchema.safeParse(value).success).toBe(false);
    }
  });

  it('requires a MOD creator to be the immutable owner', () => {
    expect(createPackageDraftInputSchema.safeParse({
      type: 'mod',
      slug: 'snow',
      ownerProfileId: profileId,
      publisherId,
      createdByProfileId: profileId,
      draft,
    }).success).toBe(true);
    expect(createPackageDraftInputSchema.safeParse({
      type: 'mod',
      slug: 'snow',
      ownerProfileId: profileId,
      publisherId,
      createdByProfileId: '01890d57-02d8-7cc1-98a1-123456789abd',
      draft,
    }).success).toBe(false);
  });

  it('requires optimistic concurrency metadata for every save', () => {
    expect(saveAuthoringDraftInputSchema.safeParse({
      draftId: profileId,
      expectedRevision: 0,
      updatedByProfileId: profileId,
      draft,
    }).success).toBe(true);
    expect(saveAuthoringDraftInputSchema.safeParse({
      draftId: profileId,
      expectedRevision: -1,
      updatedByProfileId: profileId,
      draft,
    }).success).toBe(false);
  });
});
