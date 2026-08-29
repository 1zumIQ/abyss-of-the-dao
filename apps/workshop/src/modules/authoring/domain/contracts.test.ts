import { describe, expect, it } from 'vitest';

import { WORKSHOP_PACKAGE_TITLE_MAX_LENGTH } from '@/modules/content/domain';

import {
  createNextVersionDraftCommandSchemaV1,
  createPackageDraftCommandSchemaV1,
  deleteUnpublishedPackageCommandSchemaV1,
  WORKSHOP_PACKAGE_SLUG_MAX_LENGTH,
  workshopPackageSlugSchema,
  workshopWorkItemStatusSchema,
} from './contracts';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789abd';

describe('authoring command contracts', () => {
  it('persists only the review lifecycle and terminal publication state', () => {
    expect(workshopWorkItemStatusSchema.options).toEqual([
      'draft',
      'awaiting_review',
      'rejected',
      'approved',
      'published',
    ]);
  });

  it('accepts canonical package slugs only', () => {
    expect(workshopPackageSlugSchema.safeParse('snow_theme').success).toBe(true);
    expect(workshopPackageSlugSchema.safeParse('s'.repeat(
      WORKSHOP_PACKAGE_SLUG_MAX_LENGTH,
    )).success).toBe(true);
    expect(workshopPackageSlugSchema.safeParse('s'.repeat(
      WORKSHOP_PACKAGE_SLUG_MAX_LENGTH + 1,
    )).success).toBe(false);
    for (const value of ['Snow', 'snow-theme', '_snow', 'snow__theme']) {
      expect(workshopPackageSlugSchema.safeParse(value).success).toBe(false);
    }
  });

  it('keeps only author-owned fields at the create boundary', () => {
    expect(createPackageDraftCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { clientRequestId, displayName: 'Snow', slug: 'snow' },
    }).success).toBe(true);
    expect(createPackageDraftCommandSchemaV1.parse({
      schemaVersion: 1,
      additiveEnvelopeField: true,
      data: {
        displayName: 'Snow',
        slug: 'snow',
        clientRequestId,
        ownerProfileId: draftId,
      },
    })).toEqual({
      schemaVersion: 1,
      data: { clientRequestId, displayName: 'Snow', slug: 'snow' },
    });
    expect(createPackageDraftCommandSchemaV1.safeParse({
      schemaVersion: 2,
      data: { clientRequestId, displayName: 'Snow', slug: 'snow' },
    }).success).toBe(false);
    expect(createPackageDraftCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        displayName: 'x'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH),
        slug: 'snow',
        clientRequestId,
      },
    }).success).toBe(true);
    expect(createPackageDraftCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        displayName: 'x'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH + 1),
        slug: 'snow',
        clientRequestId,
      },
    }).success).toBe(false);
  });

  it('uses a versioned hard-delete command', () => {
    expect(deleteUnpublishedPackageCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { packageRecordId: draftId },
    }).success).toBe(true);
    expect(deleteUnpublishedPackageCommandSchemaV1.parse({
      schemaVersion: 1,
      data: { packageRecordId: draftId, actorProfileId: draftId },
    })).toEqual({
      schemaVersion: 1,
      data: { packageRecordId: draftId },
    });
  });

  it('lets the server select next-version lineage from only a package identity', () => {
    expect(createNextVersionDraftCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { clientRequestId, packageRecordId: draftId },
    }).success).toBe(true);
    expect(createNextVersionDraftCommandSchemaV1.parse({
      schemaVersion: 1,
      additiveEnvelopeField: true,
      data: {
        packageRecordId: draftId,
        clientRequestId,
        baseReleaseId: '01890d57-02d8-7cc1-98a1-123456789abd',
      },
    })).toEqual({
      schemaVersion: 1,
      data: { clientRequestId, packageRecordId: draftId },
    });
    expect(createNextVersionDraftCommandSchemaV1.safeParse({
      schemaVersion: 2,
      data: { clientRequestId, packageRecordId: draftId },
    }).success).toBe(false);
  });
});
