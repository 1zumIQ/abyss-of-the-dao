import { describe, expect, it } from 'vitest';

import {
  restoreWorkshopPackageCommandCodec,
  softDeleteWorkshopPackageCommandCodec,
  workshopModerationAuditCodec,
  workshopPackageModerationHttpResponseCodec,
  workshopPackageModerationMutationSchemaV1,
  workshopPackageModerationStateSchemaV1,
} from './contracts';
import {
  workshopPackageGovernanceItemSchemaV1,
  workshopPackageGovernanceResponseCodec,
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

const softDeleteCommandV1 = {
  mutationId,
  packageRecordId,
  expectedAvailability: 'available' as const,
  expectedAvailabilityRevision: 2,
  expectedAvailabilityUpdatedAt: availableAt,
  reason: 'Policy violation',
};

const restoreCommandV1 = {
  mutationId: otherMutationId,
  packageRecordId,
  expectedAvailability: 'withdrawn' as const,
  expectedAvailabilityRevision: 3,
  expectedAvailabilityUpdatedAt: withdrawnAt,
  reason: 'Appeal accepted',
};

const auditV1 = {
  sourceAuditSchemaVersion: 1 as const,
  eventId: mutationId,
  action: 'soft_delete' as const,
  commandLineage: {
    sourceCommandSchemaVersion: 1 as const,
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

const governanceItemV1 = {
  packageRecordId,
  packageId,
  packageType: 'mod' as const,
  title: 'Snow',
  publisherDisplayName: 'Snow Studio',
  firstPublishedAt: availableAt,
  latestVersion: '1.0.0',
  releaseCount: 1,
  availability: 'available' as const,
  availabilityRevision: 2,
  availabilityUpdatedAt: availableAt,
};

describe('Workshop package availability commands', () => {
  it('round-trips additive current commands through the v1 codec', () => {
    const additiveSoftDeleteCommand = {
      ...softDeleteCommandV1,
      additiveData: true,
    };
    const encodedSoftDelete = softDeleteWorkshopPackageCommandCodec.encode(
      additiveSoftDeleteCommand,
    );
    expect(encodedSoftDelete).toEqual({
      schemaVersion: 1,
      data: softDeleteCommandV1,
    });
    expect(softDeleteWorkshopPackageCommandCodec.decode({
      ...encodedSoftDelete,
      additiveEnvelope: true,
      data: { ...encodedSoftDelete.data, additiveData: true },
    }).data).toEqual(softDeleteCommandV1);

    const encodedRestore = restoreWorkshopPackageCommandCodec.encode(restoreCommandV1);
    expect(restoreWorkshopPackageCommandCodec.decode(encodedRestore).data)
      .toEqual(restoreCommandV1);
  });

  it('fails closed on future, invalid, and direction-mismatched commands', () => {
    expect(softDeleteWorkshopPackageCommandCodec.safeDecode({
      schemaVersion: 2,
      data: softDeleteCommandV1,
    }).success).toBe(false);
    expect(softDeleteWorkshopPackageCommandCodec.safeDecode({
      schemaVersion: 3,
      data: softDeleteCommandV1,
    }).success).toBe(false);
    expect(softDeleteWorkshopPackageCommandCodec.safeDecode({
      schemaVersion: 1,
      data: { ...softDeleteCommandV1, mutationId: 'not-a-uuid' },
    }).success).toBe(false);
    expect(softDeleteWorkshopPackageCommandCodec.safeDecode({
      schemaVersion: 1,
      data: { ...softDeleteCommandV1, expectedAvailability: 'withdrawn' },
    }).success).toBe(false);
  });
});

describe('Workshop package availability state and HTTP responses', () => {
  it('requires availability, deletion, revision, and mutation lineage consistency', () => {
    expect(workshopPackageModerationStateSchemaV1.parse({
      ...withdrawnState,
      additiveState: true,
    })).toEqual(withdrawnState);
    expect(workshopPackageModerationStateSchemaV1.safeParse({
      ...availableState,
      availability: 'withdrawn',
    }).success).toBe(false);
    expect(workshopPackageModerationStateSchemaV1.safeParse({
      ...withdrawnState,
      deletedAt: availableAt,
    }).success).toBe(false);
    expect(workshopPackageModerationMutationSchemaV1.safeParse({
      sourceCommandSchemaVersion: 2,
      mutationId,
      changed: true,
      state: withdrawnState,
    }).success).toBe(false);
    expect(workshopPackageModerationMutationSchemaV1.safeParse({
      sourceCommandSchemaVersion: 1,
      mutationId: null,
      changed: true,
      state: withdrawnState,
    }).success).toBe(false);
  });

  it('round-trips v1 HTTP responses and strips additive owned fields', () => {
    const mutation = {
      sourceCommandSchemaVersion: 1 as const,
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
    }).data).toEqual(mutation);
    expect(workshopPackageModerationHttpResponseCodec.safeDecode({
      ...encoded, schemaVersion: 2,
    }).success).toBe(false);
  });


});

describe('Workshop package availability audit', () => {
  it('round-trips additive current audits through the v1 codec', () => {
    const additiveAudit = {
      ...auditV1,
      additiveAudit: true,
    };
    const encoded = workshopModerationAuditCodec.encode(additiveAudit);
    expect(encoded).toEqual({ schemaVersion: 1, data: auditV1 });
    expect(workshopModerationAuditCodec.decode({
      ...encoded,
      additiveEnvelope: true,
      data: {
        ...encoded.data,
        additiveAudit: true,
        actor: { ...encoded.data.actor, additiveActor: true },
      },
    }).data).toEqual(auditV1);
  });

  it('compares audit precondition times by instant while preserving current lineage', () => {
    const equivalentOffset = '2026-07-19T08:00:00.000+08:00';
    const offsetAudit = {
      ...auditV1,
      commandLineage: {
        ...auditV1.commandLineage,
        expectedAvailabilityUpdatedAt: equivalentOffset,
      },
    };
    expect(workshopModerationAuditCodec.encode(offsetAudit).data.commandLineage)
      .toEqual(offsetAudit.commandLineage);

  });

  it.each([
    ['event identity', { eventId: otherMutationId }],
    ['transition direction', { action: 'restore' as const }],
    ['revision jump', {
      after: { ...auditV1.after, availabilityRevision: 5 },
    }],
    ['transition timestamp', {
      after: { ...auditV1.after, updatedAt: '2026-07-19T02:00:00.000Z' },
    }],
    ['non-advancing availability timestamp', {
      after: {
        ...auditV1.after,
        availabilityUpdatedAt: availableAt,
        deletedAt: availableAt,
        updatedAt: availableAt,
      },
    }],
    ['deletion timestamp', {
      after: {
        ...auditV1.after,
        deletedAt: '2026-07-19T02:00:00.000Z',
      },
    }],
    ['command precondition', {
      commandLineage: {
        ...auditV1.commandLineage,
        expectedAvailabilityRevision: 1,
      },
    }],
  ])('rejects an invalid current audit %s invariant', (_label, patch) => {
    expect(workshopModerationAuditCodec.safeDecode({
      schemaVersion: 1,
      data: { ...auditV1, ...patch },
    }).success).toBe(false);
  });

  it('fails closed on unknown audit versions', () => {
    expect(workshopModerationAuditCodec.safeDecode({
      schemaVersion: 2,
      data: auditV1,
    }).success).toBe(false);
    expect(workshopModerationAuditCodec.safeDecode({
      schemaVersion: 3,
      data: auditV1,
    }).success).toBe(false);
  });
});

describe('Workshop package governance responses', () => {
  it('round-trips additive v1 governance data with exact availability lineage', () => {
    const additiveItem = { ...governanceItemV1, additiveItem: true };
    const additiveReadModel = {
      items: [additiveItem],
      nextCursor: null,
      additiveReadModel: true,
    };
    const encoded = workshopPackageGovernanceResponseCodec.encode(additiveReadModel);
    expect(encoded).toEqual({
      schemaVersion: 1,
      data: { items: [governanceItemV1], nextCursor: null },
    });
    expect(workshopPackageGovernanceResponseCodec.decode({
      ...encoded,
      additiveEnvelope: true,
    }).data).toEqual({
      items: [governanceItemV1],
      nextCursor: null,
    });
  });

  it('rejects inconsistent current rows and future response versions', () => {
    expect(workshopPackageGovernanceItemSchemaV1.safeParse({
      ...governanceItemV1,
      availability: 'withdrawn',
    }).success).toBe(false);
    expect(workshopPackageGovernanceItemSchemaV1.safeParse({
      ...governanceItemV1,
      availabilityRevision: 3,
    }).success).toBe(false);
    expect(workshopPackageGovernanceItemSchemaV1.safeParse({
      ...governanceItemV1,
      publisherDisplayName: null,
    }).success).toBe(false);
    expect(workshopPackageGovernanceItemSchemaV1.safeParse({
      ...governanceItemV1,
      packageId: 'dlc:daoyuan.snow',
      packageType: 'dlc',
    }).success).toBe(false);
    expect(workshopPackageGovernanceItemSchemaV1.safeParse({
      ...governanceItemV1,
      packageId: 'dlc:daoyuan.snow',
      packageType: 'dlc',
      publisherDisplayName: null,
    }).success).toBe(true);
    expect(workshopPackageGovernanceResponseCodec.safeDecode({
      schemaVersion: 2,
      data: { items: [governanceItemV1], nextCursor: null },
    }).success).toBe(false);
    expect(workshopPackageGovernanceResponseCodec.safeDecode({
      schemaVersion: 3,
      data: { items: [governanceItemV1], nextCursor: null },
    }).success).toBe(false);
  });
});
