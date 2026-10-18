import { describe, expect, it } from 'vitest';

import {
  restoreWorkshopPackageCommandCodec,
  softDeleteWorkshopPackageCommandCodec,
  softDeleteWorkshopPackageCommandReader,
  softDeleteWorkshopPackageCommandSchemaV1,
  workshopModerationAuditCodec,
  workshopModerationAuditEnvelopeSchemaV1,
  workshopModerationAuditReadCodec,
  workshopPackageModerationHttpResponseCodec,
  workshopPackageModerationHttpResponseSchemaV1,
  workshopPackageModerationMutationSchemaV2,
  workshopPackageModerationStateSchemaV2,
} from './contracts';
import {
  workshopPackageGovernanceItemSchemaV2,
  workshopPackageGovernanceResponseCodec,
  workshopPackageGovernanceResponseSchemaV1,
} from './governance';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39301';
const actorProfileId = '019b1022-8a8e-7a86-96e8-3d458ac39302';
const mutationId = '019b1022-8a8e-7a86-96e8-3d458ac39303';
const otherMutationId = '019b1022-8a8e-7a86-96e8-3d458ac39304';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const availableAt = '2026-07-19T00:00:00.000Z';
const withdrawnAt = '2026-07-19T01:00:00.000Z';

const availableState = {
  packageRecordId,
  packageId,
  availability: 'available' as const,
  availabilityRevision: 2,
  availabilityUpdatedAt: availableAt,
  deletedAt: null,
  deletedByProfileId: null,
  updatedAt: availableAt,
};

const withdrawnState = {
  packageRecordId,
  packageId,
  availability: 'withdrawn' as const,
  availabilityRevision: 3,
  availabilityUpdatedAt: withdrawnAt,
  deletedAt: withdrawnAt,
  deletedByProfileId: actorProfileId,
  updatedAt: withdrawnAt,
};

const softDeleteCommandV2 = {
  mutationId,
  packageRecordId,
  expectedAvailability: 'available' as const,
  expectedAvailabilityRevision: 2,
  expectedAvailabilityUpdatedAt: availableAt,
  reason: 'Policy violation',
};

const restoreCommandV2 = {
  mutationId: otherMutationId,
  packageRecordId,
  expectedAvailability: 'withdrawn' as const,
  expectedAvailabilityRevision: 3,
  expectedAvailabilityUpdatedAt: withdrawnAt,
  reason: 'Appeal accepted',
};

const auditV2 = {
  sourceAuditSchemaVersion: 2 as const,
  eventId: mutationId,
  action: 'soft_delete' as const,
  commandLineage: {
    sourceCommandSchemaVersion: 2 as const,
    mutationId,
    expectedAvailability: 'available' as const,
    expectedAvailabilityRevision: 2,
    expectedAvailabilityUpdatedAt: availableAt,
  },
  actor: { profileId: actorProfileId },
  target: { packageRecordId, packageId },
  before: {
    availability: availableState.availability,
    availabilityRevision: availableState.availabilityRevision,
    availabilityUpdatedAt: availableState.availabilityUpdatedAt,
    deletedAt: availableState.deletedAt,
    deletedByProfileId: availableState.deletedByProfileId,
    updatedAt: availableState.updatedAt,
  },
  after: {
    availability: withdrawnState.availability,
    availabilityRevision: withdrawnState.availabilityRevision,
    availabilityUpdatedAt: withdrawnState.availabilityUpdatedAt,
    deletedAt: withdrawnState.deletedAt,
    deletedByProfileId: withdrawnState.deletedByProfileId,
    updatedAt: withdrawnState.updatedAt,
  },
  reason: 'Policy violation',
};

const governanceItemV2 = {
  packageRecordId,
  packageId,
  packageType: 'mod' as const,
  ownerPublisherId: publisherId,
  firstPublishedAt: availableAt,
  availability: 'available' as const,
  availabilityRevision: 2,
  availabilityUpdatedAt: availableAt,
  deletedAt: null,
  updatedAt: availableAt,
  latestRelease: {
    version: '1.0.0',
    publishedAt: availableAt,
  },
  releaseCount: 1,
};

describe('Workshop package availability commands', () => {
  it('round-trips additive V2 commands through V2-only writers and readers', () => {
    const additiveSoftDeleteCommand = {
      ...softDeleteCommandV2,
      additiveData: true,
    };
    const encodedSoftDelete = softDeleteWorkshopPackageCommandCodec.encode(
      additiveSoftDeleteCommand,
    );
    expect(encodedSoftDelete).toEqual({
      schemaVersion: 2,
      data: softDeleteCommandV2,
    });
    expect(softDeleteWorkshopPackageCommandReader.decode({
      ...encodedSoftDelete,
      additiveEnvelope: true,
      data: { ...encodedSoftDelete.data, additiveData: true },
    }).data).toEqual({
      sourceCommandSchemaVersion: 2,
      ...softDeleteCommandV2,
    });

    const encodedRestore = restoreWorkshopPackageCommandCodec.encode(restoreCommandV2);
    expect(restoreWorkshopPackageCommandCodec.decode(encodedRestore).data).toEqual({
      sourceCommandSchemaVersion: 2,
      ...restoreCommandV2,
    });
  });

  it('preserves the V1 command lineage without inventing mutation metadata', () => {
    const legacy = softDeleteWorkshopPackageCommandSchemaV1.parse({
      schemaVersion: 1,
      additiveEnvelope: true,
      data: {
        packageRecordId,
        expectedDeletedAt: null,
        expectedUpdatedAt: availableAt,
        reason: 'Policy violation',
        additiveData: true,
      },
    });
    expect(softDeleteWorkshopPackageCommandReader.decode(legacy).data).toEqual({
      sourceCommandSchemaVersion: 1,
      mutationId: null,
      packageRecordId,
      expectedDeletedAt: null,
      expectedUpdatedAt: availableAt,
      reason: 'Policy violation',
    });
    const legacyReadData = softDeleteWorkshopPackageCommandReader.decode(legacy).data;
    expect(() => {
      // @ts-expect-error Exercise the runtime writer boundary with migrated legacy data.
      softDeleteWorkshopPackageCommandCodec.encode(legacyReadData);
    }).toThrow();
    expect('encode' in softDeleteWorkshopPackageCommandReader).toBe(false);
  });

  it('fails closed on future, invalid, and direction-mismatched commands', () => {
    expect(softDeleteWorkshopPackageCommandReader.safeDecode({
      schemaVersion: 3,
      data: softDeleteCommandV2,
    }).success).toBe(false);
    expect(softDeleteWorkshopPackageCommandCodec.safeDecode({
      schemaVersion: 2,
      data: { ...softDeleteCommandV2, mutationId: 'not-a-uuid' },
    }).success).toBe(false);
    expect(softDeleteWorkshopPackageCommandCodec.safeDecode({
      schemaVersion: 2,
      data: { ...softDeleteCommandV2, expectedAvailability: 'withdrawn' },
    }).success).toBe(false);
  });
});

describe('Workshop package availability state and HTTP responses', () => {
  it('requires availability, deletion, revision, and mutation lineage consistency', () => {
    expect(workshopPackageModerationStateSchemaV2.parse({
      ...withdrawnState,
      additiveState: true,
    })).toEqual(withdrawnState);
    expect(workshopPackageModerationStateSchemaV2.safeParse({
      ...availableState,
      availability: 'withdrawn',
    }).success).toBe(false);
    expect(workshopPackageModerationStateSchemaV2.safeParse({
      ...withdrawnState,
      deletedAt: availableAt,
    }).success).toBe(false);
    expect(workshopPackageModerationMutationSchemaV2.safeParse({
      sourceCommandSchemaVersion: 1,
      mutationId,
      changed: true,
      state: withdrawnState,
    }).success).toBe(false);
    expect(workshopPackageModerationMutationSchemaV2.safeParse({
      sourceCommandSchemaVersion: 2,
      mutationId: null,
      changed: true,
      state: withdrawnState,
    }).success).toBe(false);
  });

  it('round-trips V2 HTTP responses and strips additive owned fields', () => {
    const mutation = {
      sourceCommandSchemaVersion: 2 as const,
      mutationId,
      changed: true,
      state: {
        packageRecordId,
        packageId,
        availability: 'withdrawn' as const,
        availabilityRevision: 3,
        availabilityUpdatedAt: withdrawnAt,
        deletedAt: withdrawnAt,
        updatedAt: withdrawnAt,
      },
    };
    const encoded = workshopPackageModerationHttpResponseCodec.encode(mutation);
    expect(workshopPackageModerationHttpResponseCodec.decode({
      ...encoded,
      additiveEnvelope: true,
      data: {
        ...encoded.data,
        additiveMutation: true,
        state: { ...encoded.data.state, additiveState: true },
      },
    }).data).toEqual({
      sourceResponseSchemaVersion: 2,
      ...mutation,
    });
  });

  it('migrates V1 HTTP responses without guessing command, revision, or time lineage', () => {
    const legacy = workshopPackageModerationHttpResponseSchemaV1.parse({
      schemaVersion: 1,
      data: {
        value: {
          packageRecordId,
          packageId,
          deletedAt: withdrawnAt,
          updatedAt: withdrawnAt,
          additiveState: true,
        },
        changed: true,
        additiveMutation: true,
      },
      additiveEnvelope: true,
    });
    const decoded = workshopPackageModerationHttpResponseCodec.decode(legacy).data;
    expect(decoded).toMatchObject({
      sourceResponseSchemaVersion: 1,
      sourceCommandSchemaVersion: null,
      mutationId: null,
      state: {
        availability: 'withdrawn',
        availabilityRevision: null,
        availabilityUpdatedAt: null,
      },
    });
    expect(() => {
      // @ts-expect-error Exercise the runtime writer boundary with migrated legacy data.
      workshopPackageModerationHttpResponseCodec.encode(decoded);
    }).toThrow();
    expect(workshopPackageModerationHttpResponseCodec.safeDecode({
      schemaVersion: 3,
      data: legacy.data,
    }).success).toBe(false);
  });
});

describe('Workshop package availability audit', () => {
  it('round-trips additive V2 audits through a V2-only writer', () => {
    const additiveAudit = {
      ...auditV2,
      additiveAudit: true,
    };
    const encoded = workshopModerationAuditCodec.encode(additiveAudit);
    expect(encoded).toEqual({ schemaVersion: 2, data: auditV2 });
    expect(workshopModerationAuditCodec.decode({
      ...encoded,
      additiveEnvelope: true,
      data: {
        ...encoded.data,
        additiveAudit: true,
        actor: { ...encoded.data.actor, additiveActor: true },
      },
    }).data).toEqual(auditV2);
  });

  it('compares audit precondition times by instant while preserving raw lineage', () => {
    const equivalentOffset = '2026-07-19T08:00:00.000+08:00';
    const v2OffsetAudit = {
      ...auditV2,
      commandLineage: {
        ...auditV2.commandLineage,
        expectedAvailabilityUpdatedAt: equivalentOffset,
      },
    };
    expect(workshopModerationAuditCodec.encode(v2OffsetAudit).data.commandLineage)
      .toEqual(v2OffsetAudit.commandLineage);

    const v1OffsetAudit = {
      ...auditV2,
      eventId: otherMutationId,
      commandLineage: {
        sourceCommandSchemaVersion: 1 as const,
        expectedDeletedAt: null,
        expectedUpdatedAt: equivalentOffset,
      },
    };
    expect(workshopModerationAuditCodec.encode(v1OffsetAudit).data.commandLineage)
      .toEqual(v1OffsetAudit.commandLineage);
  });

  it('migrates V1 audit history to explicitly non-replayable legacy data', () => {
    const legacyData = {
      action: 'soft_delete' as const,
      actor: { profileId: actorProfileId },
      target: { packageRecordId, packageId },
      before: { deletedAt: null, deletedByProfileId: null },
      after: { deletedAt: withdrawnAt, deletedByProfileId: actorProfileId },
      reason: 'Policy violation',
    };
    const legacy = workshopModerationAuditEnvelopeSchemaV1.parse({
      schemaVersion: 1,
      data: { ...legacyData, additiveAudit: true },
      additiveEnvelope: true,
    });
    const decoded = workshopModerationAuditCodec.decode(legacy).data;
    expect(decoded).toEqual({
      sourceAuditSchemaVersion: 1,
      eventId: null,
      action: 'soft_delete',
      commandLineage: {
        sourceCommandSchemaVersion: null,
        mutationId: null,
        expectedDeletedAt: null,
        expectedUpdatedAt: null,
        expectedAvailability: null,
        expectedAvailabilityRevision: null,
        expectedAvailabilityUpdatedAt: null,
      },
      actor: legacyData.actor,
      target: legacyData.target,
      before: {
        availability: 'available',
        availabilityRevision: null,
        availabilityUpdatedAt: null,
        deletedAt: null,
        deletedByProfileId: null,
        updatedAt: null,
      },
      after: {
        availability: 'withdrawn',
        availabilityRevision: null,
        availabilityUpdatedAt: null,
        deletedAt: withdrawnAt,
        deletedByProfileId: actorProfileId,
        updatedAt: null,
      },
      reason: 'Policy violation',
    });
    expect(() => {
      // @ts-expect-error Exercise the runtime writer boundary with migrated legacy data.
      workshopModerationAuditCodec.encode(decoded);
    }).toThrow();
    expect('encode' in workshopModerationAuditReadCodec).toBe(false);
  });

  it.each([
    ['event identity', { eventId: otherMutationId }],
    ['transition direction', { action: 'restore' as const }],
    ['revision jump', {
      after: { ...auditV2.after, availabilityRevision: 5 },
    }],
    ['transition timestamp', {
      after: { ...auditV2.after, updatedAt: '2026-07-19T02:00:00.000Z' },
    }],
    ['non-advancing availability timestamp', {
      after: {
        ...auditV2.after,
        availabilityUpdatedAt: availableAt,
        deletedAt: availableAt,
        updatedAt: availableAt,
      },
    }],
    ['deletion timestamp', {
      after: {
        ...auditV2.after,
        deletedAt: '2026-07-19T02:00:00.000Z',
      },
    }],
    ['command precondition', {
      commandLineage: {
        ...auditV2.commandLineage,
        expectedAvailabilityRevision: 1,
      },
    }],
  ])('rejects an invalid V2 audit %s invariant', (_label, patch) => {
    expect(workshopModerationAuditCodec.safeDecode({
      schemaVersion: 2,
      data: { ...auditV2, ...patch },
    }).success).toBe(false);
  });

  it('fails closed on future audit versions', () => {
    expect(workshopModerationAuditCodec.safeDecode({
      schemaVersion: 3,
      data: auditV2,
    }).success).toBe(false);
  });
});

describe('Workshop package governance responses', () => {
  it('round-trips additive V2 governance data with exact availability lineage', () => {
    const additiveItem = { ...governanceItemV2, additiveItem: true };
    const additiveReadModel = {
      items: [additiveItem],
      nextCursor: null,
      additiveReadModel: true,
    };
    const encoded = workshopPackageGovernanceResponseCodec.encode(additiveReadModel);
    expect(encoded).toEqual({
      schemaVersion: 2,
      data: { items: [governanceItemV2], nextCursor: null },
    });
    expect(workshopPackageGovernanceResponseCodec.decode({
      ...encoded,
      additiveEnvelope: true,
    }).data).toEqual({
      sourceGovernanceSchemaVersion: 2,
      items: [governanceItemV2],
      nextCursor: null,
    });
  });

  it('migrates V1 governance rows without guessing revision or transition time', () => {
    const { availability, availabilityRevision, availabilityUpdatedAt, ...legacyItem } =
      governanceItemV2;
    expect(availability).toBe('available');
    expect(availabilityRevision).toBe(2);
    expect(availabilityUpdatedAt).toBe(availableAt);
    const legacy = workshopPackageGovernanceResponseSchemaV1.parse({
      schemaVersion: 1,
      data: {
        items: [{ ...legacyItem, additiveItem: true }],
        nextCursor: null,
        additiveReadModel: true,
      },
      additiveEnvelope: true,
    });
    const decoded = workshopPackageGovernanceResponseCodec.decode(legacy).data;
    expect(decoded).toMatchObject({
      sourceGovernanceSchemaVersion: 1,
      items: [{
        availability: 'available',
        availabilityRevision: null,
        availabilityUpdatedAt: null,
      }],
    });
    expect(() => {
      // @ts-expect-error Exercise the runtime writer boundary with migrated legacy data.
      workshopPackageGovernanceResponseCodec.encode(decoded);
    }).toThrow();
  });

  it('rejects inconsistent current rows and future response versions', () => {
    expect(workshopPackageGovernanceItemSchemaV2.safeParse({
      ...governanceItemV2,
      availability: 'withdrawn',
    }).success).toBe(false);
    expect(workshopPackageGovernanceItemSchemaV2.safeParse({
      ...governanceItemV2,
      availabilityRevision: 3,
    }).success).toBe(false);
    expect(workshopPackageGovernanceItemSchemaV2.safeParse({
      ...governanceItemV2,
      updatedAt: '2026-07-18T23:59:59.000Z',
    }).success).toBe(false);
    expect(workshopPackageGovernanceResponseCodec.safeDecode({
      schemaVersion: 3,
      data: { items: [governanceItemV2], nextCursor: null },
    }).success).toBe(false);
  });
});
