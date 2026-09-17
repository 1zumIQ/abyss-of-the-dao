import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  projectWorkshopPackageReleaseModerationHttpMutation,
  restoreWorkshopPackageReleaseCommandCodec,
  workshopPackageReleaseModerationAuditCodec,
  workshopPackageReleaseModerationHttpResponseCodec,
  workshopPackageReleaseModerationStateSchemaV1,
  WorkshopReleaseModerationError,
  yankWorkshopPackageReleaseCommandCodec,
} from './release-contracts';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39301';
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac39302';
const actorProfileId = '019b1022-8a8e-7a86-96e8-3d458ac39303';
const mutationId = '019b1022-8a8e-7a86-96e8-3d458ac39304';
const restoreMutationId = '019b1022-8a8e-7a86-96e8-3d458ac39305';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const publishedAt = '2026-07-20T00:00:00.000Z';
const availableAt = '2026-07-20T00:00:00.000Z';
const yankedAt = '2026-07-20T01:00:00.000Z';
const restoredAt = '2026-07-20T02:00:00.000Z';

const availableState = {
  packageRecordId,
  packageId,
  releaseId,
  version: '1.2.3',
  publishedAt,
  availability: 'available' as const,
  availabilityRevision: 2,
  availabilityUpdatedAt: availableAt,
  yankedAt: null,
  yankedByProfileId: null,
};

const yankedState = {
  ...availableState,
  availability: 'yanked' as const,
  availabilityRevision: 3,
  availabilityUpdatedAt: yankedAt,
  yankedAt,
  yankedByProfileId: actorProfileId,
};

const restoredState = {
  ...availableState,
  availabilityRevision: 4,
  availabilityUpdatedAt: restoredAt,
};

const yankCommand = {
  mutationId,
  packageRecordId,
  releaseId,
  expectedAvailability: 'available' as const,
  expectedAvailabilityRevision: 2,
  expectedAvailabilityUpdatedAt: availableAt,
  reason: 'Registry policy violation',
};

const restoreCommand = {
  mutationId: restoreMutationId,
  packageRecordId,
  releaseId,
  expectedAvailability: 'yanked' as const,
  expectedAvailabilityRevision: 3,
  expectedAvailabilityUpdatedAt: yankedAt,
  reason: 'Appeal accepted',
};

const yankAudit = {
  mutationId,
  action: 'yank' as const,
  actor: { profileId: actorProfileId },
  target: {
    packageRecordId,
    packageId,
    releaseId,
    version: '1.2.3',
  },
  before: {
    availability: availableState.availability,
    availabilityRevision: availableState.availabilityRevision,
    availabilityUpdatedAt: availableState.availabilityUpdatedAt,
    yankedAt: availableState.yankedAt,
    yankedByProfileId: availableState.yankedByProfileId,
  },
  after: {
    availability: yankedState.availability,
    availabilityRevision: yankedState.availabilityRevision,
    availabilityUpdatedAt: yankedState.availabilityUpdatedAt,
    yankedAt: yankedState.yankedAt,
    yankedByProfileId: yankedState.yankedByProfileId,
  },
  reason: 'Registry policy violation',
};

describe('Workshop package release moderation commands', () => {
  it('round-trips current commands and strips additive owned fields', () => {
    const yankEnvelope = yankWorkshopPackageReleaseCommandCodec.encode(yankCommand);
    expect(yankEnvelope).toEqual({ schemaVersion: 1, data: yankCommand });
    expect(yankWorkshopPackageReleaseCommandCodec.decode({
      ...yankEnvelope,
      additiveEnvelope: true,
      data: { ...yankEnvelope.data, additiveData: true },
    }).data).toEqual(yankCommand);

    const restoreEnvelope = restoreWorkshopPackageReleaseCommandCodec.encode(
      restoreCommand,
    );
    expect(restoreWorkshopPackageReleaseCommandCodec.decode(restoreEnvelope).data)
      .toEqual(restoreCommand);
  });

  it('fails closed on future, malformed, and direction-mismatched commands', () => {
    expect(yankWorkshopPackageReleaseCommandCodec.safeDecode({
      schemaVersion: 2,
      data: yankCommand,
    }).success).toBe(false);
    expect(yankWorkshopPackageReleaseCommandCodec.safeDecode({
      schemaVersion: 1,
      data: { ...yankCommand, expectedAvailability: 'yanked' },
    }).success).toBe(false);
    expect(yankWorkshopPackageReleaseCommandCodec.safeDecode({
      schemaVersion: 1,
      data: { ...yankCommand, reason: ' padded ' },
    }).success).toBe(false);
    expect(yankWorkshopPackageReleaseCommandCodec.safeDecode({
      schemaVersion: 1,
      data: {
        ...yankCommand,
        expectedAvailabilityRevision: Number.MAX_SAFE_INTEGER + 1,
      },
    }).success).toBe(false);
    expect(yankWorkshopPackageReleaseCommandCodec.safeDecodeJson('{')).toMatchObject({
      success: false,
    });
  });
});

describe('Workshop package release moderation state and HTTP response', () => {
  it('accepts consistent release availability state', () => {
    expect(workshopPackageReleaseModerationStateSchemaV1.parse({
      ...availableState,
      additiveState: true,
    })).toEqual(availableState);
    expect(workshopPackageReleaseModerationStateSchemaV1.parse(yankedState))
      .toEqual(yankedState);
  });

  it.each([
    ['availability', { availability: 'yanked' as const }],
    ['revision parity', { availabilityRevision: 3 }],
    ['missing actor', {
      ...yankedState,
      yankedByProfileId: null,
    }],
    ['unpaired actor', { yankedByProfileId: actorProfileId }],
    ['yank timestamp', {
      ...yankedState,
      yankedAt: restoredAt,
    }],
    ['pre-publication transition', {
      availabilityUpdatedAt: '2026-07-19T23:59:59.999Z',
    }],
  ])('rejects inconsistent %s state', (_label, patch) => {
    expect(workshopPackageReleaseModerationStateSchemaV1.safeParse({
      ...availableState,
      ...patch,
    }).success).toBe(false);
  });

  it('projects the actor-free HTTP state and round-trips its V1 envelope', () => {
    const projected = projectWorkshopPackageReleaseModerationHttpMutation({
      mutationId,
      changed: true,
      state: yankedState,
    });
    expect(projected).toEqual({
      mutationId,
      changed: true,
      state: {
        packageRecordId,
        packageId,
        releaseId,
        version: '1.2.3',
        publishedAt,
        availability: 'yanked',
        availabilityRevision: 3,
        availabilityUpdatedAt: yankedAt,
        yankedAt,
      },
    });

    const encoded = workshopPackageReleaseModerationHttpResponseCodec.encode(projected);
    expect(workshopPackageReleaseModerationHttpResponseCodec.decode({
      ...encoded,
      additiveEnvelope: true,
      data: {
        ...encoded.data,
        state: { ...encoded.data.state, additiveState: true },
      },
    }).data).toEqual(projected);
    expect(workshopPackageReleaseModerationHttpResponseCodec.safeDecode({
      schemaVersion: 2,
      data: projected,
    }).success).toBe(false);
  });
});

describe('Workshop package release moderation audit', () => {
  it('round-trips a valid yank audit and strips additive fields', () => {
    const encoded = workshopPackageReleaseModerationAuditCodec.encode(yankAudit);
    expect(encoded).toEqual({ schemaVersion: 1, data: yankAudit });
    expect(workshopPackageReleaseModerationAuditCodec.decode({
      ...encoded,
      additiveEnvelope: true,
      data: {
        ...encoded.data,
        actor: { ...encoded.data.actor, additiveActor: true },
      },
    }).data).toEqual(yankAudit);
  });

  it('accepts a restore transition while preserving the original yank actor', () => {
    const restoreAudit = {
      ...yankAudit,
      mutationId: restoreMutationId,
      action: 'restore' as const,
      before: yankAudit.after,
      after: {
        availability: restoredState.availability,
        availabilityRevision: restoredState.availabilityRevision,
        availabilityUpdatedAt: restoredState.availabilityUpdatedAt,
        yankedAt: restoredState.yankedAt,
        yankedByProfileId: restoredState.yankedByProfileId,
      },
      reason: 'Appeal accepted',
    };
    expect(workshopPackageReleaseModerationAuditCodec.encode(restoreAudit).data)
      .toEqual(restoreAudit);
  });

  it.each([
    ['direction', { action: 'restore' as const }],
    ['revision jump', {
      after: { ...yankAudit.after, availabilityRevision: 5 },
    }],
    ['non-advancing time', {
      after: {
        ...yankAudit.after,
        availabilityUpdatedAt: availableAt,
        yankedAt: availableAt,
      },
    }],
    ['wrong yank actor', {
      after: {
        ...yankAudit.after,
        yankedByProfileId: restoreMutationId,
      },
    }],
    ['unpaired yank time', {
      after: { ...yankAudit.after, yankedAt: null },
    }],
  ])('rejects invalid audit %s', (_label, patch) => {
    expect(workshopPackageReleaseModerationAuditCodec.safeDecode({
      schemaVersion: 1,
      data: { ...yankAudit, ...patch },
    }).success).toBe(false);
  });

  it('fails closed on future audit versions', () => {
    expect(workshopPackageReleaseModerationAuditCodec.safeDecode({
      schemaVersion: 2,
      data: yankAudit,
    }).success).toBe(false);
  });
});

describe('Workshop release moderation errors', () => {
  it('preserves the stable domain error code', () => {
    const error = new WorkshopReleaseModerationError(
      'RELEASE_STATE_CONFLICT',
      'Release changed concurrently',
    );
    expect(error).toMatchObject({
      name: 'WorkshopReleaseModerationError',
      code: 'RELEASE_STATE_CONFLICT',
    });
  });
});

describe('Workshop release moderation frozen v1 bytes', () => {
  // Frozen bytes of the release-revision v1 writers; every moderation codec is
  // single-version, so each fixture pins the current reader against them.
  it('reads the shipped frozen yank and restore command bytes', () => {
    expect(decodeFrozenBytes(
      yankWorkshopPackageReleaseCommandCodec,
      '{"schemaVersion":1,"data":{"mutationId":"019b1022-8a8e-7a86-96e8-3d458ac39304","packageRecordId":"019b1022-8a8e-7a86-96e8-3d458ac39301","releaseId":"019b1022-8a8e-7a86-96e8-3d458ac39302","expectedAvailability":"available","expectedAvailabilityRevision":2,"expectedAvailabilityUpdatedAt":"2026-07-20T00:00:00.000Z","reason":"Registry policy violation"}}',
    ).data).toMatchObject({
      mutationId,
      expectedAvailability: 'available',
      expectedAvailabilityRevision: 2,
    });
    expect(decodeFrozenBytes(
      restoreWorkshopPackageReleaseCommandCodec,
      '{"schemaVersion":1,"data":{"mutationId":"019b1022-8a8e-7a86-96e8-3d458ac39305","packageRecordId":"019b1022-8a8e-7a86-96e8-3d458ac39301","releaseId":"019b1022-8a8e-7a86-96e8-3d458ac39302","expectedAvailability":"yanked","expectedAvailabilityRevision":3,"expectedAvailabilityUpdatedAt":"2026-07-20T01:00:00.000Z","reason":"Appeal accepted"}}',
    ).data).toMatchObject({
      mutationId: restoreMutationId,
      expectedAvailability: 'yanked',
      expectedAvailabilityRevision: 3,
    });
  });

  it('reads the shipped frozen HTTP response bytes', () => {
    const decoded = decodeFrozenBytes(
      workshopPackageReleaseModerationHttpResponseCodec,
      '{"schemaVersion":1,"data":{"mutationId":"019b1022-8a8e-7a86-96e8-3d458ac39304","changed":true,"state":{"packageRecordId":"019b1022-8a8e-7a86-96e8-3d458ac39301","packageId":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","releaseId":"019b1022-8a8e-7a86-96e8-3d458ac39302","version":"1.2.3","publishedAt":"2026-07-20T00:00:00.000Z","availability":"yanked","availabilityRevision":3,"availabilityUpdatedAt":"2026-07-20T01:00:00.000Z","yankedAt":"2026-07-20T01:00:00.000Z"}}}',
    );

    expect(decoded.data.state).toMatchObject({
      packageId,
      availability: 'yanked',
      availabilityRevision: 3,
      yankedAt,
    });
    expect(decoded.data.state).not.toHaveProperty('yankedByProfileId');
  });

  it('reads the shipped frozen audit bytes', () => {
    const decoded = decodeFrozenBytes(
      workshopPackageReleaseModerationAuditCodec,
      '{"schemaVersion":1,"data":{"mutationId":"019b1022-8a8e-7a86-96e8-3d458ac39304","action":"yank","actor":{"profileId":"019b1022-8a8e-7a86-96e8-3d458ac39303"},"target":{"packageRecordId":"019b1022-8a8e-7a86-96e8-3d458ac39301","packageId":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","releaseId":"019b1022-8a8e-7a86-96e8-3d458ac39302","version":"1.2.3"},"before":{"availability":"available","availabilityRevision":2,"availabilityUpdatedAt":"2026-07-20T00:00:00.000Z","yankedAt":null,"yankedByProfileId":null},"after":{"availability":"yanked","availabilityRevision":3,"availabilityUpdatedAt":"2026-07-20T01:00:00.000Z","yankedAt":"2026-07-20T01:00:00.000Z","yankedByProfileId":"019b1022-8a8e-7a86-96e8-3d458ac39303"},"reason":"Registry policy violation"}}',
    );

    expect(decoded.data).toMatchObject({
      action: 'yank',
      before: { availability: 'available', availabilityRevision: 2 },
      after: { availability: 'yanked', availabilityRevision: 3 },
    });
  });
});
