import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';

import type {
  ListWorkshopPackageReleaseGovernanceQueryV1,
  WorkshopPackageReleaseGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import type { WorkshopPackageReleaseReadPersistence } from './persistence';
import {
  findWorkshopPackageRecordId,
  readWorkshopPackageReleaseGovernancePackage,
  readWorkshopPackageReleases,
} from './release-governance';

type Persistence = WorkshopPackageReleaseReadPersistence<WorkshopDatabaseTransaction>;

const adapter = {
  findPackageRecordId: vi.fn<Persistence['findPackageRecordId']>(),
  readPackage: vi.fn<Persistence['readPackage']>(),
  readPackageReleases: vi.fn<Persistence['readPackageReleases']>(),
};

const ids = {
  moderator: '019b1022-8a8e-7a86-96e8-3d458ac39b01',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac39b02',
  release: '019b1022-8a8e-7a86-96e8-3d458ac39b03',
} as const;
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const transaction = Object.freeze({ name: 'transaction' }) as unknown as
  WorkshopDatabaseTransaction;

const moderator: WorkshopActor = {
  profileId: ids.moderator,
  publisherId,
  status: 'active',
  roles: ['moderator'],
};

const readModel: WorkshopPackageReleaseGovernanceReadModelV1 = {
  package: {
    packageRecordId: ids.packageRecord,
    packageId,
    packageType: 'mod',
    title: 'Snow',
    publisher: { publisherId, displayName: 'Snow Studio', username: 'snowstudio' },
    firstPublishedAt: '2026-07-19T00:00:00.000Z',
    latestVersion: '1.0.0',
    releaseCount: 1,
    wikiEntryCount: 3,
    availability: 'withdrawn',
    availabilityRevision: 1,
    availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
    unlistedBy: { publisherId, displayName: 'Moderator', username: 'moderator' },
  },
  items: [{
    releaseId: ids.release,
    version: '1.0.0',
    publishedAt: '2026-07-19T00:00:00.000Z',
    availability: 'available',
    availabilityRevision: 0,
    availabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
    withdrawnBy: null,
  }],
  nextCursor: null,
};

function persistence(
  result: WorkshopPackageReleaseGovernanceReadModelV1 | null = readModel,
): void {
  adapter.readPackageReleases.mockReset().mockResolvedValue(result);
}

describe('Workshop package release governance reads', () => {
  it.each<readonly [WorkshopActor['roles']]>([
    [['moderator']],
    [['admin']],
    [['moderator', 'admin']],
  ])('allows current roles %j to read exact releases', async (roles) => {
    persistence();

    await expect(readWorkshopPackageReleases(
      { ...moderator, roles },
      transaction,
      ids.packageRecord,
      {},
      adapter,
    )).resolves.toEqual(readModel);
    expect(adapter.readPackageReleases).toHaveBeenCalledWith(
      transaction,
      ids.packageRecord,
      {
        cursor: null,
        limit: 50,
      } satisfies ListWorkshopPackageReleaseGovernanceQueryV1,
    );
  });

  it('preserves a missing published package as a distinct null result', async () => {
    persistence(null);

    await expect(readWorkshopPackageReleases(
      moderator,
      transaction,
      ids.packageRecord,
      { cursor: null, limit: 50 },
      adapter,
    )).resolves.toBeNull();
  });

  it.each([
    ['ordinary publisher', { ...moderator, roles: [] }, 'FORBIDDEN'],
    ['banned moderator', { ...moderator, status: 'banned' as const }, 'PROFILE_BANNED'],
  ])('does not expose release governance data to a %s', async (_label, actor, code) => {
    persistence();

    await expect(readWorkshopPackageReleases(
      actor,
      transaction,
      ids.packageRecord,
      { cursor: null, limit: 50 },
      adapter,
    )).rejects.toMatchObject({ code });
    expect(adapter.readPackageReleases).not.toHaveBeenCalled();
  });

  it.each([
    ['identity', 'not-a-package-record-id', { cursor: null, limit: 50 }],
    ['pagination', ids.packageRecord, { cursor: null, limit: 51 }],
  ] as const)('rejects invalid %s before persistence', async (_label, packageRecordId, query) => {
    persistence();

    await expect(readWorkshopPackageReleases(
      moderator,
      transaction,
      packageRecordId,
      query,
      adapter,
    )).rejects.toBeInstanceOf(z.ZodError);
    expect(adapter.readPackageReleases).not.toHaveBeenCalled();
  });

  it('fails closed when persistence returns an invalid availability projection', async () => {
    persistence({
      ...readModel,
      items: [{
        ...readModel.items[0]!,
        availability: 'yanked',
        withdrawnBy: null,
      }],
    });

    await expect(readWorkshopPackageReleases(
      moderator,
      transaction,
      ids.packageRecord,
      { cursor: null, limit: 50 },
      adapter,
    )).rejects.toBeInstanceOf(z.ZodError);
  });
});

describe('Workshop work head reads', () => {
  it('reads the work without its versions for a moderator', async () => {
    adapter.readPackage.mockReset().mockResolvedValue(readModel.package);

    await expect(readWorkshopPackageReleaseGovernancePackage(
      moderator,
      transaction,
      ids.packageRecord,
      adapter,
    )).resolves.toEqual(readModel.package);
    expect(adapter.readPackage).toHaveBeenCalledWith(transaction, ids.packageRecord);
  });

  it('resolves a package ID to its record for a moderator', async () => {
    adapter.findPackageRecordId.mockReset().mockResolvedValue(ids.packageRecord);

    await expect(findWorkshopPackageRecordId(moderator, transaction, packageId, adapter))
      .resolves.toBe(ids.packageRecord);
    expect(adapter.findPackageRecordId).toHaveBeenCalledWith(transaction, packageId);
  });

  it('forbids an ordinary publisher from resolving a package ID before persistence', async () => {
    adapter.findPackageRecordId.mockReset();

    await expect(findWorkshopPackageRecordId({ ...moderator, roles: [] }, transaction, packageId, adapter))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(adapter.findPackageRecordId).not.toHaveBeenCalled();
  });

  it('rejects an invalid package ID before persistence', async () => {
    adapter.findPackageRecordId.mockReset();

    await expect(findWorkshopPackageRecordId(moderator, transaction, 'not a package', adapter))
      .rejects.toBeInstanceOf(z.ZodError);
    expect(adapter.findPackageRecordId).not.toHaveBeenCalled();
  });
});
