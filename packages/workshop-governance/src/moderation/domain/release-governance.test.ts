import { describe, expect, it } from 'vitest';

import {
  listWorkshopPackageReleaseGovernanceQuerySchemaV1,
  workshopPackageReleaseGovernanceItemSchemaV1,
  workshopPackageReleaseGovernancePackageSchemaV1,
  workshopPackageReleaseGovernanceReadModelSchemaV1,
  workshopPackageReleaseGovernanceResponseCodec,
} from './release-governance';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39301';
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac39302';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const publishedAt = '2026-07-20T00:00:00.000Z';
const yankedAt = '2026-07-20T01:00:00.000Z';
const publisher = { publisherId, displayName: 'Snow Studio', username: 'snowstudio' };
const operator = {
  publisherId: `pub_v1_${'c'.repeat(32)}`,
  displayName: 'Moderator',
  username: 'moderator',
};

const governancePackage = {
  packageRecordId,
  packageId,
  packageType: 'mod' as const,
  title: 'Snow',
  publisher,
  firstPublishedAt: publishedAt,
  latestVersion: '1.2.3',
  releaseCount: 1,
  wikiEntryCount: 0,
  availability: 'available' as const,
  availabilityRevision: 2,
  availabilityUpdatedAt: publishedAt,
  unlistedBy: null,
};

const availableRelease = {
  releaseId,
  version: '1.2.3',
  publishedAt,
  availability: 'available' as const,
  availabilityRevision: 0,
  availabilityUpdatedAt: publishedAt,
  withdrawnBy: null,
};

describe('Workshop package release governance query', () => {
  it('applies bounded defaults and accepts an exact cursor', () => {
    expect(listWorkshopPackageReleaseGovernanceQuerySchemaV1.parse({})).toEqual({
      cursor: null,
      limit: 50,
    });
    expect(listWorkshopPackageReleaseGovernanceQuerySchemaV1.parse({
      cursor: { publishedAt, releaseId },
      limit: 1,
      additiveQuery: true,
    })).toEqual({
      cursor: { publishedAt, releaseId },
      limit: 1,
    });
  });

  it.each([0, 51, Number.MAX_SAFE_INTEGER + 1])(
    'rejects the out-of-bounds limit %s',
    (limit) => {
      expect(listWorkshopPackageReleaseGovernanceQuerySchemaV1.safeParse({
        limit,
      }).success).toBe(false);
    },
  );
});

describe('Workshop package release governance read model', () => {
  it('allows release moderation inside a withdrawn package', () => {
    expect(workshopPackageReleaseGovernancePackageSchemaV1.parse({
      ...governancePackage,
      availability: 'withdrawn',
      availabilityRevision: 3,
      unlistedBy: operator,
    })).toMatchObject({
      availability: 'withdrawn',
      availabilityRevision: 3,
      unlistedBy: operator,
    });
  });

  it('names official DLC without a publisher', () => {
    expect(workshopPackageReleaseGovernancePackageSchemaV1.parse({
      ...governancePackage,
      packageId: 'dlc:daoyuan.snow',
      packageType: 'dlc',
      publisher: null,
    })).toMatchObject({ packageType: 'dlc', publisher: null });
  });

  it('counts the Wiki entries as a non-negative integer', () => {
    expect(workshopPackageReleaseGovernancePackageSchemaV1.safeParse({
      ...governancePackage,
      wikiEntryCount: -1,
    }).success).toBe(false);
    const { wikiEntryCount: _omitted, ...withoutCount } = governancePackage;
    expect(workshopPackageReleaseGovernancePackageSchemaV1.safeParse(withoutCount).success)
      .toBe(false);
  });

  it('requires package type, identity, ownership, and availability parity to agree', () => {
    expect(workshopPackageReleaseGovernancePackageSchemaV1.safeParse({
      ...governancePackage,
      publisher: null,
    }).success).toBe(false);
    expect(workshopPackageReleaseGovernancePackageSchemaV1.safeParse({
      ...governancePackage,
      packageType: 'dlc',
    }).success).toBe(false);
    expect(workshopPackageReleaseGovernancePackageSchemaV1.safeParse({
      ...governancePackage,
      availabilityRevision: 3,
    }).success).toBe(false);
    expect(workshopPackageReleaseGovernancePackageSchemaV1.safeParse({
      ...governancePackage,
      unlistedBy: operator,
    }).success).toBe(false);
    expect(workshopPackageReleaseGovernancePackageSchemaV1.safeParse({
      ...governancePackage,
      availability: 'withdrawn',
      availabilityRevision: 3,
    }).success).toBe(false);
  });

  it('accepts available and yanked releases with exact availability lineage', () => {
    expect(workshopPackageReleaseGovernanceItemSchemaV1.parse({
      ...availableRelease,
      additiveItem: true,
    })).toEqual(availableRelease);
    expect(workshopPackageReleaseGovernanceItemSchemaV1.parse({
      ...availableRelease,
      availability: 'yanked',
      availabilityRevision: 1,
      availabilityUpdatedAt: yankedAt,
      withdrawnBy: operator,
    })).toMatchObject({
      availability: 'yanked',
      availabilityRevision: 1,
      withdrawnBy: operator,
    });
  });

  it.each([
    ['availability pair', { availability: 'yanked' as const }],
    ['revision parity', { availabilityRevision: 1 }],
    ['operator on an available release', { withdrawnBy: operator }],
    ['yank without its operator', {
      availability: 'yanked' as const,
      availabilityRevision: 1,
      availabilityUpdatedAt: yankedAt,
    }],
    ['pre-publication transition', {
      availabilityUpdatedAt: '2026-07-19T23:59:59.999Z',
    }],
  ])('rejects inconsistent release %s', (_label, patch) => {
    expect(workshopPackageReleaseGovernanceItemSchemaV1.safeParse({
      ...availableRelease,
      ...patch,
    }).success).toBe(false);
  });

  it('enforces the read-model item cap', () => {
    expect(workshopPackageReleaseGovernanceReadModelSchemaV1.safeParse({
      package: governancePackage,
      items: Array.from({ length: 51 }, () => availableRelease),
      nextCursor: null,
    }).success).toBe(false);
  });
});

describe('Workshop package release governance response', () => {
  it('round-trips V1 responses and strips additive owned fields', () => {
    const readModel = {
      package: governancePackage,
      items: [availableRelease],
      nextCursor: { publishedAt, releaseId },
    };
    const encoded = workshopPackageReleaseGovernanceResponseCodec.encode(readModel);
    expect(encoded).toEqual({ schemaVersion: 1, data: readModel });
    expect(workshopPackageReleaseGovernanceResponseCodec.decode({
      ...encoded,
      additiveEnvelope: true,
      data: {
        ...encoded.data,
        package: { ...encoded.data.package, additivePackage: true },
        items: [{ ...encoded.data.items[0]!, additiveItem: true }],
      },
    }).data).toEqual(readModel);
  });

  it('fails closed on a future response version', () => {
    expect(workshopPackageReleaseGovernanceResponseCodec.safeDecode({
      schemaVersion: 2,
      data: {
        package: governancePackage,
        items: [availableRelease],
        nextCursor: null,
      },
    }).success).toBe(false);
  });

  it('rejects the shipped v1 governance response bytes, which pages refresh past', () => {
    // A first-party page projection (schema-evolution.md §2.1): the shape changed in place, so
    // bytes from the release-revision writer, which named the owner by publisher ID and carried
    // no title or operators, fail closed and the page reloads.
    expect(workshopPackageReleaseGovernanceResponseCodec.safeDecode(JSON.parse(
      '{"schemaVersion":1,"data":{"package":{"packageRecordId":"019b1022-8a8e-7a86-96e8-3d458ac39301","packageId":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","packageType":"mod","ownerPublisherId":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","firstPublishedAt":"2026-07-20T00:00:00.000Z","availability":"available","availabilityRevision":2,"availabilityUpdatedAt":"2026-07-20T00:00:00.000Z"},"items":[{"releaseId":"019b1022-8a8e-7a86-96e8-3d458ac39302","version":"1.2.3","publishedAt":"2026-07-20T00:00:00.000Z","availability":"available","availabilityRevision":0,"availabilityUpdatedAt":"2026-07-20T00:00:00.000Z","yankedAt":null}],"nextCursor":{"publishedAt":"2026-07-20T00:00:00.000Z","releaseId":"019b1022-8a8e-7a86-96e8-3d458ac39302"}}}',
    )).success).toBe(false);
  });
});
