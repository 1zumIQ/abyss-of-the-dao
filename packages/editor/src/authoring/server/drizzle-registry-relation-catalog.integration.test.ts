import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { seedWorkshopPackage } from '@daoyuan/database/testing/workshop/fixtures';

import {
  createDrizzleWorkshopAuthoringRegistryRelationLookup,
} from './drizzle-registry-relation-catalog';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const availablePackageId = `mod:${publisherId}.available`;
const deletedPackageId = `mod:${publisherId}.deleted`;
const unpublishedPackageId = `mod:${publisherId}.unpublished`;

function uuid(value: number): string {
  return `019b1022-8a8e-7a86-96e8-${value.toString(16).padStart(12, '0')}`;
}

let testDatabase: WorkshopPGliteTestDatabase;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    const ownerProfileId = uuid(4);
    const created = new Date('2026-07-18T00:00:00Z');
    const deleted = new Date('2026-07-19T00:00:00Z');
    for (const seed of [
      { packageRecordId: uuid(1), slug: 'available', firstPublishedAt: created },
      {
        packageRecordId: uuid(2),
        slug: 'deleted',
        firstPublishedAt: created,
        deletedAt: deleted,
        deletedByProfileId: ownerProfileId,
        availabilityRevision: 1,
        availabilityUpdatedAt: deleted,
        updatedAt: deleted,
      },
      { packageRecordId: uuid(3), slug: 'unpublished', firstPublishedAt: null },
    ]) {
      await seedWorkshopPackage(testDatabase, {
        ownerProfileId,
        publisherId,
        availabilityUpdatedAt: created,
        createdAt: created,
        updatedAt: created,
        ...seed,
      });
    }
  });
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Drizzle Workshop authoring Registry relation lookup', () => {
  it('returns only published, non-deleted package targets', async () => {
    const lookup = createDrizzleWorkshopAuthoringRegistryRelationLookup();
    const requestedIds = [
      unpublishedPackageId,
      availablePackageId,
      deletedPackageId,
      availablePackageId,
    ];

    const result = await testDatabase.execute((database) => (
      database.transaction((transaction) => lookup.readAvailableTargetPackageIds(
        transaction as WorkshopDatabaseTransaction,
        requestedIds,
      ))
    ));

    expect(result).toEqual([availablePackageId]);
  });
});
