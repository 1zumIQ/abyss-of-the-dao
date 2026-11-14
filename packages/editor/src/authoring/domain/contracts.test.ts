import { describe, expect, it } from 'vitest';

import { WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH } from '@daoyuan/content/workshop-identity';
import { WORKSHOP_PACKAGE_TITLE_MAX_LENGTH } from '@daoyuan/domain/mod-content/primitives';

import {
  createNextVersionDraftCommandSchemaV1,
  createPackageDraftCommandSchemaV1,
  deleteUnpublishedPackageCommandSchemaV1,
} from './contracts';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789abd';

describe('authoring command contracts', () => {
  it('creates a package only with a new local name within the creation cap', () => {
    const create = (slug: string) => createPackageDraftCommandSchemaV1.safeParse({
      schemaVersion: 1,
      data: { clientRequestId, displayName: 'Snow', slug },
    }).success;
    expect(create('s'.repeat(WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH))).toBe(true);
    expect(create('s'.repeat(WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH + 1))).toBe(false);
    expect(create('snow-theme')).toBe(false);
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
