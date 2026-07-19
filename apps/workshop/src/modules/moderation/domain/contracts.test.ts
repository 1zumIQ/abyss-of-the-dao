import { describe, expect, it } from '@jest/globals';

import {
  softDeleteWorkshopPackageCommandSchemaV1,
  workshopPackageModerationHttpResponseSchemaV1,
  workshopModerationAuditCodec,
  workshopModerationAuditEnvelopeSchemaV1,
} from './contracts';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39301';
const actorProfileId = '019b1022-8a8e-7a86-96e8-3d458ac39302';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;

describe('Workshop moderation contracts', () => {
  it('strips additive V1 request fields while rejecting unknown future versions', () => {
    expect(softDeleteWorkshopPackageCommandSchemaV1.parse({
      schemaVersion: 1,
      data: {
        packageRecordId,
        expectedDeletedAt: null,
        expectedUpdatedAt: '2026-07-19T00:00:00.000Z',
        reason: 'Policy violation',
        additiveData: true,
      },
      additiveEnvelope: true,
    })).toEqual({
      schemaVersion: 1,
      data: {
        packageRecordId,
        expectedDeletedAt: null,
        expectedUpdatedAt: '2026-07-19T00:00:00.000Z',
        reason: 'Policy violation',
      },
    });
    expect(softDeleteWorkshopPackageCommandSchemaV1.safeParse({
      schemaVersion: 2,
      data: {
        packageRecordId,
        expectedDeletedAt: null,
        expectedUpdatedAt: '2026-07-19T00:00:00.000Z',
        reason: 'Policy violation',
      },
    }).success).toBe(false);
  });

  it('normalizes additive persisted audit fields and fails closed on future versions', () => {
    const data = {
      action: 'soft_delete' as const,
      actor: { profileId: actorProfileId },
      target: { packageRecordId, packageId },
      before: { deletedAt: null, deletedByProfileId: null },
      after: {
        deletedAt: '2026-07-19T01:00:00.000Z',
        deletedByProfileId: actorProfileId,
      },
      reason: 'Policy violation',
    };
    expect(workshopModerationAuditCodec.decode(
      workshopModerationAuditCodec.encode(data),
    ).data).toEqual(data);
    expect(workshopModerationAuditEnvelopeSchemaV1.parse({
      ...workshopModerationAuditCodec.encode(data),
      unexpected: true,
      data: { ...data, extension: true },
    })).toEqual(workshopModerationAuditCodec.encode(data));
    expect(workshopModerationAuditCodec.safeDecode({
      schemaVersion: 2,
      data,
    }).success).toBe(false);
  });

  it('normalizes additive moderation HTTP response fields', () => {
    const response = {
      schemaVersion: 1 as const,
      data: {
        value: {
          packageRecordId,
          packageId,
          deletedAt: null,
          updatedAt: '2026-07-19T00:00:00.000Z',
        },
        changed: false,
      },
    };
    expect(workshopPackageModerationHttpResponseSchemaV1.parse({
      ...response,
      extension: true,
      data: { ...response.data, extension: true },
    })).toEqual(response);
  });

  it('rejects persisted audits whose action and deletion states disagree', () => {
    const base = {
      actor: { profileId: actorProfileId },
      target: { packageRecordId, packageId },
      reason: 'Policy violation',
    };
    const malformed = [
      {
        ...base,
        action: 'soft_delete',
        before: { deletedAt: null, deletedByProfileId: null },
        after: { deletedAt: null, deletedByProfileId: null },
      },
      {
        ...base,
        action: 'soft_delete',
        before: { deletedAt: null, deletedByProfileId: null },
        after: {
          deletedAt: '2026-07-19T01:00:00.000Z',
          deletedByProfileId: '019b1022-8a8e-7a86-96e8-3d458ac39303',
        },
      },
      {
        ...base,
        action: 'restore',
        before: {
          deletedAt: '2026-07-19T01:00:00.000Z',
          deletedByProfileId: null,
        },
        after: { deletedAt: null, deletedByProfileId: null },
      },
      {
        ...base,
        action: 'restore',
        before: {
          deletedAt: '2026-07-19T01:00:00.000Z',
          deletedByProfileId: actorProfileId,
        },
        after: {
          deletedAt: '2026-07-19T02:00:00.000Z',
          deletedByProfileId: actorProfileId,
        },
      },
    ];

    for (const data of malformed) {
      expect(workshopModerationAuditCodec.safeDecode({
        schemaVersion: 1,
        data,
      }).success).toBe(false);
    }
  });
});
