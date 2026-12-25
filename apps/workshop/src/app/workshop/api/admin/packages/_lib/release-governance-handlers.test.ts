import { parseReleaseGovernanceQuery } from '@/app/workshop/_lib/governance-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import {
  expectPrivateNoStore,
  inexactZoneFlagEnvironment,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

import {
  createReleaseGovernanceHandlers,
} from './release-governance-handlers';

const readPackageReleases = vi.hoisted(() => vi.fn<
  typeof import('@daoyuan/workshop-governance/moderation/server/release-governance').readWorkshopPackageReleases
>());

vi.mock('@daoyuan/workshop-governance/moderation/server/release-governance', () => ({
  readWorkshopPackageReleases: readPackageReleases,
}));

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39901';
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac39902';
const origin = 'https://daoyuan.example';
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
const allowPrimarySession = vi.fn(async () => undefined);
const transaction = {} as WorkshopDatabaseTransaction;
const moderator: WorkshopActor = {
  profileId: '019b1022-8a8e-7a86-96e8-3d458ac39903',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: ['moderator'],
};
const operator = {
  publisherId: moderator.publisherId,
  displayName: 'Moderator',
  username: 'moderator',
};
const model = {
  package: {
    packageRecordId,
    packageId: 'dlc:daoyuan.snow',
    packageType: 'dlc' as const,
    title: 'Snow',
    publisher: null,
    firstPublishedAt: '2026-07-19T00:00:00.000Z',
    latestVersion: '1.2.3',
    releaseCount: 1,
    wikiEntryCount: 0,
    availability: 'withdrawn' as const,
    availabilityRevision: 1,
    availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
    unlistedBy: operator,
  },
  items: [{
    releaseId,
    version: '1.2.3',
    publishedAt: '2026-07-19T00:00:00.000Z',
    availability: 'yanked' as const,
    availabilityRevision: 1,
    availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
    withdrawnBy: operator,
  }],
  nextCursor: null,
};

function request(search = '') {
  return new Request(
    `${origin}/workshop/api/admin/packages/${packageRecordId}/releases${search}`,
  );
}

function requestIdentity(): WorkshopRequestIdentity<WorkshopDatabaseTransaction> {
  return {
    readActor: vi.fn(async () => moderator),
    withExistingActor: vi.fn(async (_request, callback) => ({
      actor: moderator,
      result: await callback(moderator, transaction),
    })),
    withMutationActor: vi.fn(async () => {
      throw new Error('Mutation identity must not be used for governance reads');
    }),
  };
}

function handlers(
  overrides: Partial<Parameters<typeof createReleaseGovernanceHandlers>[0]> = {},
) {
  return createReleaseGovernanceHandlers({
    requestIdentity: requestIdentity(),
    environment,
    ...overrides,
    requirePrimarySession:
      overrides.requirePrimarySession ?? allowPrimarySession,
  });
}

beforeEach(() => {
  readPackageReleases.mockReset().mockResolvedValue(model);
});

describe('Workshop PackageRelease governance HTTP handlers', () => {
  it('returns a bounded no-store V1 read model including withdrawn packages', async () => {
    const response = await handlers().readPackageReleases(
      request('?limit=50'),
      Promise.resolve({ packageRecordId }),
    );
    expect(response.status).toBe(200);
    expectPrivateNoStore(response);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: model,
    });
    expect(readPackageReleases).toHaveBeenCalledWith(
      moderator,
      transaction,
      packageRecordId,
      { cursor: null, limit: 50 },
    );
  });

  it('parses only paired stable cursors and a 1..50 limit', () => {
    expect(parseReleaseGovernanceQuery(request(
      `?cursorPublishedAt=${encodeURIComponent(model.items[0].publishedAt)}`
      + `&cursorReleaseId=${releaseId}&limit=1`,
    ))).toEqual({
      cursor: {
        publishedAt: model.items[0].publishedAt,
        releaseId,
      },
      limit: 1,
    });
    for (const search of [
      '?cursorReleaseId=' + releaseId,
      '?limit=51',
      '?limit=01',
      '?future=true',
      '?limit=1&limit=2',
      '?schemaVersion=2',
    ]) {
      expect(parseReleaseGovernanceQuery(request(search))).toBeNull();
    }
  });

  it('answers a malformed package record ID as missing without reading it', async () => {
    const response = await handlers().readPackageReleases(
      request(),
      Promise.resolve({ packageRecordId: 'not-a-package-record-id' }),
    );

    expect(response.status).toBe(404);
    expect(readPackageReleases).not.toHaveBeenCalled();
  });

  it('returns hidden 404 for missing packages and disabled zone', async () => {
    readPackageReleases.mockResolvedValueOnce(null);
    await expect(handlers().readPackageReleases(
      request(),
      Promise.resolve({ packageRecordId }),
    )).resolves.toMatchObject({ status: 404 });

    const identity = requestIdentity();
    const disabled = handlers({
      requestIdentity: identity,
      environment: inexactZoneFlagEnvironment,
    });
    await expect(disabled.readPackageReleases(
      request(),
      Promise.resolve({ packageRecordId }),
    )).resolves.toMatchObject({ status: 404 });
    expect(identity.withExistingActor).not.toHaveBeenCalled();
  });
});
