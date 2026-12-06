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

  it.each([
    ['a future schema version 2', 2, softDeleteCommandV1],
    ['a future schema version 3', 3, softDeleteCommandV1],
    ['an invalid mutation ID', 1, { ...softDeleteCommandV1, mutationId: 'not-a-uuid' }],
    ['a direction-mismatched precondition', 1,
      { ...softDeleteCommandV1, expectedAvailability: 'withdrawn' }],
  ])('fails closed on a soft-delete command with %s', (_case, schemaVersion, data) => {
    expect(softDeleteWorkshopPackageCommandCodec.safeDecode({ schemaVersion, data }).success)
      .toBe(false);
  });
});

describe('Workshop package availability state and HTTP responses', () => {
  it('parses a consistent withdrawn state and strips additive fields', () => {
    expect(workshopPackageModerationStateSchemaV1.parse({
      ...withdrawnState,
      additiveState: true,
    })).toEqual(withdrawnState);
  });

  it.each([
    ['a withdrawn state without deletion', workshopPackageModerationStateSchemaV1,
      { ...availableState, availability: 'withdrawn' }],
    ['a deletion time that differs from the availability time', workshopPackageModerationStateSchemaV1,
      { ...withdrawnState, deletedAt: availableAt }],
    ['a mutation from a future command schema', workshopPackageModerationMutationSchemaV1,
      { sourceCommandSchemaVersion: 2, mutationId, changed: true, state: withdrawnState }],
    ['a changed mutation without a mutation ID', workshopPackageModerationMutationSchemaV1,
      { sourceCommandSchemaVersion: 1, mutationId: null, changed: true, state: withdrawnState }],
  ] as const)('rejects %s', (_case, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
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

  it.each([2, 3])('fails closed on unknown audit version %i', (schemaVersion) => {
    expect(workshopModerationAuditCodec.safeDecode({ schemaVersion, data: auditV1 }).success)
      .toBe(false);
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

  it.each([
    ['a withdrawn availability with an even revision', { availability: 'withdrawn' }],
    ['an available row with an odd revision', { availabilityRevision: 3 }],
    ['a mod without a publisher display name', { publisherDisplayName: null }],
    ['a DLC row with a publisher display name', { packageId: 'dlc:daoyuan.snow', packageType: 'dlc' }],
  ])('rejects %s', (_case, patch) => {
    expect(workshopPackageGovernanceItemSchemaV1.safeParse({ ...governanceItemV1, ...patch }).success)
      .toBe(false);
  });

  it('accepts a DLC row without a publisher display name', () => {
    expect(workshopPackageGovernanceItemSchemaV1.safeParse({
      ...governanceItemV1,
      packageId: 'dlc:daoyuan.snow',
      packageType: 'dlc',
      publisherDisplayName: null,
    }).success).toBe(true);
  });

  it.each([2, 3])('fails closed on governance response version %i', (schemaVersion) => {
    expect(workshopPackageGovernanceResponseCodec.safeDecode({
      schemaVersion,
      data: { items: [governanceItemV1], nextCursor: null },
    }).success).toBe(false);
  });
});
