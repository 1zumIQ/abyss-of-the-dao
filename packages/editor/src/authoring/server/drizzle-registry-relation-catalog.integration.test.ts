import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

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
    await testDatabase.database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, first_published_at, deleted_at,
        deleted_by_profile_id, availability_revision,
        availability_updated_at, created_at, updated_at
      ) values
        ($1, 'mod', 'available', $4, $5, $4, '2026-07-18T00:00:00Z', null, null,
          0, '2026-07-18T00:00:00Z', '2026-07-18T00:00:00Z',
          '2026-07-18T00:00:00Z'),
        ($2, 'mod', 'deleted', $4, $5, $4, '2026-07-18T00:00:00Z',
          '2026-07-19T00:00:00Z', $4, 1, '2026-07-19T00:00:00Z',
          '2026-07-18T00:00:00Z', '2026-07-19T00:00:00Z'),
        ($3, 'mod', 'unpublished', $4, $5, $4, null, null, null,
          0, '2026-07-18T00:00:00Z', '2026-07-18T00:00:00Z',
          '2026-07-18T00:00:00Z')
    `, [uuid(1), uuid(2), uuid(3), uuid(4), publisherId]);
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
