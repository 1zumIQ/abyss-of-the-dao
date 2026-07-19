import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import { workshopConfigurations } from '@/platform/database/schema';
import { findPostgresError } from '@/platform/database/server';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import { createDrizzleWorkshopConfigurationRepository } from './drizzle-repository';
import type {
  WorkshopConfigurationReplacement,
  WorkshopConfigurationWriteRecord,
} from './repository';
import {
  encodeConfigurationClosure,
  encodeConfigurationRootIntent,
} from './storage';

const MAX_SAFE_REVISION = Number.MAX_SAFE_INTEGER;
const MAX_CONFIGURATION_BYTES = 1024 * 1024;
const cardManifestHash = `sha256:${'c'.repeat(64)}`;
const catalogHash = 'd'.repeat(64);

function uuid(value: number): string {
  return `019b1022-8a8e-7a86-96e8-${value.toString(16).padStart(12, '0')}`;
}

const ids = {
  profileA: uuid(1),
  profileB: uuid(2),
  configurationA: uuid(10),
  configurationB: uuid(11),
  configurationC: uuid(12),
} as const;

const rootIntent = encodeConfigurationRootIntent({
  cardDataName: '《道渊》v5.2',
  enabledComponentIds: [],
  disabledComponentIds: [],
  packages: [],
  candidateSelections: [],
  disabledPackages: [],
  entryPolicies: [],
});

const closure = encodeConfigurationClosure({
  status: 'resolved',
  resolverVersion: 1,
  core: {
    id: 'daoyuan.core',
    version: '5.2.0',
    cardManifestHash,
  },
  components: [{
    id: 'daoyuan.core',
    required: true,
    enabled: true,
    effectiveVersion: '5.2.0',
  }],
  packages: [],
  disabledPackages: [],
  entryStates: [],
  loadOrder: [{ kind: 'component', id: 'daoyuan.core' }],
});

function record(
  configurationId: string,
  ownerProfileId: string = ids.profileA,
  overrides: Partial<WorkshopConfigurationWriteRecord> = {},
): WorkshopConfigurationWriteRecord {
  return {
    configurationId,
    ownerProfileId,
    revision: 0,
    coreVersion: '5.2.0',
    cardManifestHash,
    rootIntentEnvelope: rootIntent.envelope,
    rootIntentHash: rootIntent.sha256,
    rootIntentBytes: rootIntent.byteLength,
    lastValidClosureEnvelope: closure.envelope,
    closureHash: closure.sha256,
    closureBytes: closure.byteLength,
    catalogHash,
    enabledComponentCount: 1,
    activePackageCount: 0,
    ...overrides,
  };
}

function replacement(nextCatalogHash: string): WorkshopConfigurationReplacement {
  return {
    coreVersion: '5.2.0',
    cardManifestHash,
    rootIntentEnvelope: rootIntent.envelope,
    rootIntentHash: rootIntent.sha256,
    rootIntentBytes: rootIntent.byteLength,
    lastValidClosureEnvelope: closure.envelope,
    closureHash: closure.sha256,
    closureBytes: closure.byteLength,
    catalogHash: nextCatalogHash,
    enabledComponentCount: 1,
    activePackageCount: 0,
  };
}

let testDatabase: WorkshopPGliteTestDatabase;
const repository = createDrizzleWorkshopConfigurationRepository();

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

async function expectConstraint(
  operation: Promise<unknown>,
  code: '23503' | '23514',
  constraint?: string,
): Promise<void> {
  let failure: unknown;
  try {
    await operation;
  } catch (error) {
    failure = error;
  }
  expect(findPostgresError(failure, { code, constraint })).toMatchObject({
    code,
    ...(constraint ? { constraint } : {}),
  });
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  await testDatabase.database.query(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values
      ($1, $2, $3, 'snow', 'Snow'),
      ($4, $5, $6, 'rain', 'Rain')
  `, [
    ids.profileA,
    `dsk_v1_${'a'.repeat(64)}`,
    `pub_v1_${'a'.repeat(32)}`,
    ids.profileB,
    `dsk_v1_${'b'.repeat(64)}`,
    `pub_v1_${'b'.repeat(32)}`,
  ]);
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Drizzle Workshop configuration repository', () => {
  it('reads bounded summary-only pages and owner-wide persisted usage', async () => {
    await inTransaction((transaction) => repository.insert(
      transaction,
      record(ids.configurationA),
    ));
    await inTransaction((transaction) => repository.insert(
      transaction,
      record(ids.configurationB),
    ));
    await inTransaction((transaction) => repository.insert(
      transaction,
      record(ids.configurationC, ids.profileB),
    ));

    const first = await inTransaction((transaction) => repository.listOwnedPage(
      transaction,
      ids.profileA,
      { after: null, limit: 1 },
    ));
    expect(first.records).toHaveLength(1);
    expect(first.nextPosition).not.toBeNull();
    expect(first.records[0]).not.toHaveProperty('rootIntentEnvelope');
    expect(first.records[0]).not.toHaveProperty('lastValidClosureEnvelope');
    expect(first.records[0]).not.toHaveProperty('ownerProfileId');

    const second = await inTransaction((transaction) => repository.listOwnedPage(
      transaction,
      ids.profileA,
      { after: first.nextPosition, limit: 1 },
    ));
    expect(second.nextPosition).toBeNull();
    expect([
      ...first.records,
      ...second.records,
    ].map(({ configurationId }) => configurationId).sort()).toEqual([
      ids.configurationA,
      ids.configurationB,
    ]);
    await expect(inTransaction((transaction) => repository.readOwnedUsage(
      transaction,
      ids.profileA,
    ))).resolves.toEqual({
      activeConfigurationCount: 2,
      persistedEnvelopeBytes: 2 * (rootIntent.byteLength + closure.byteLength),
    });
    await expect(inTransaction((transaction) => repository.findOwned(
      transaction,
      ids.profileA,
      ids.configurationA,
    ))).resolves.toMatchObject({
      configurationId: ids.configurationA,
      ownerProfileId: ids.profileA,
      revision: 0,
      rootIntentHash: rootIntent.sha256,
      closureHash: closure.sha256,
    });
    await expect(inTransaction((transaction) => repository.findOwned(
      transaction,
      ids.profileB,
      ids.configurationA,
    ))).resolves.toBeNull();
    await expect(inTransaction((transaction) => repository.replaceIfRevision(
      transaction,
      {
        ownerProfileId: ids.profileB,
        configurationId: ids.configurationA,
        expectedRevision: 0,
        replacement: replacement('e'.repeat(64)),
      },
    ))).resolves.toBeNull();
  });

  it('allows only one same-revision compare-and-swap to succeed', async () => {
    await inTransaction((transaction) => repository.insert(
      transaction,
      record(ids.configurationA),
    ));

    const outcomes = await Promise.all([
      inTransaction((transaction) => repository.replaceIfRevision(transaction, {
        ownerProfileId: ids.profileA,
        configurationId: ids.configurationA,
        expectedRevision: 0,
        replacement: replacement('1'.repeat(64)),
      })),
      inTransaction((transaction) => repository.replaceIfRevision(transaction, {
        ownerProfileId: ids.profileA,
        configurationId: ids.configurationA,
        expectedRevision: 0,
        replacement: replacement('2'.repeat(64)),
      })),
    ]);

    expect(outcomes.filter((outcome) => outcome !== null)).toHaveLength(1);
    const stored = await inTransaction((transaction) => repository.findOwned(
      transaction,
      ids.profileA,
      ids.configurationA,
    ));
    expect(stored).toMatchObject({ revision: 1 });
    expect(['1'.repeat(64), '2'.repeat(64)]).toContain(stored?.catalogHash);
  });

  it('deletes only an exact owner and revision compare-and-swap', async () => {
    await inTransaction((transaction) => repository.insert(
      transaction,
      record(ids.configurationA),
    ));

    await expect(inTransaction((transaction) => repository.deleteIfRevision(
      transaction,
      {
        ownerProfileId: ids.profileB,
        configurationId: ids.configurationA,
        expectedRevision: 0,
      },
    ))).resolves.toBe(false);
    await expect(inTransaction((transaction) => repository.deleteIfRevision(
      transaction,
      {
        ownerProfileId: ids.profileA,
        configurationId: ids.configurationA,
        expectedRevision: 1,
      },
    ))).resolves.toBe(false);
    await expect(inTransaction((transaction) => repository.deleteIfRevision(
      transaction,
      {
        ownerProfileId: ids.profileA,
        configurationId: ids.configurationA,
        expectedRevision: 0,
      },
    ))).resolves.toBe(true);
    await expect(inTransaction((transaction) => repository.findOwned(
      transaction,
      ids.profileA,
      ids.configurationA,
    ))).resolves.toBeNull();
  });

  it('preserves PostgreSQL microsecond precision in keyset positions', async () => {
    await inTransaction((transaction) => repository.insert(
      transaction,
      record(ids.configurationA),
    ));
    await inTransaction((transaction) => repository.insert(
      transaction,
      record(ids.configurationB),
    ));
    await testDatabase.database.query(`
      update workshop_configurations
      set created_at = '2026-07-19T07:00:00Z'::timestamptz,
      updated_at = case configuration_id
        when $1 then '2026-07-19T08:00:00.123456Z'::timestamptz
        when $2 then '2026-07-19T08:00:00.123455Z'::timestamptz
      end
      where configuration_id in ($1, $2)
    `, [ids.configurationA, ids.configurationB]);

    const first = await inTransaction((transaction) => repository.listOwnedPage(
      transaction,
      ids.profileA,
      { after: null, limit: 1 },
    ));
    expect(first.nextPosition).toEqual({
      updatedAt: '2026-07-19T08:00:00.123456Z',
      configurationId: ids.configurationA,
    });
    const second = await inTransaction((transaction) => repository.listOwnedPage(
      transaction,
      ids.profileA,
      { after: first.nextPosition, limit: 1 },
    ));
    expect(second.records.map(({ configurationId }) => configurationId)).toEqual([
      ids.configurationB,
    ]);
  });

  it('enforces UUIDv7 identity and owner foreign-key constraints from the full migration chain', async () => {
    await expectConstraint(inTransaction((transaction) => repository.insert(
      transaction,
      record('019b1022-8a8e-4a86-96e8-3d458ac39010'),
    )), '23514', 'workshop_configurations_id_v7');
    await expectConstraint(inTransaction((transaction) => repository.insert(
      transaction,
      record(uuid(20), uuid(999)),
    )), '23503');
  });

  it('enforces the safe revision range at insert and compare-and-swap time', async () => {
    await expectConstraint(inTransaction((transaction) => repository.insert(
      transaction,
      record(uuid(30), ids.profileA, { revision: MAX_SAFE_REVISION + 1 }),
    )), '23514', 'workshop_configurations_revision_range');

    const atMaximum = await inTransaction((transaction) => repository.insert(
      transaction,
      record(uuid(31), ids.profileA, { revision: MAX_SAFE_REVISION }),
    ));
    expect(atMaximum.revision).toBe(MAX_SAFE_REVISION);
    await expectConstraint(inTransaction((transaction) => repository.replaceIfRevision(
      transaction,
      {
        ownerProfileId: ids.profileA,
        configurationId: atMaximum.configurationId,
        expectedRevision: MAX_SAFE_REVISION,
        replacement: replacement('3'.repeat(64)),
      },
    )), '23514', 'workshop_configurations_revision_range');
  });

  it('enforces every hash format and both canonical payload byte ranges', async () => {
    const invalidCases: readonly Readonly<{
      overrides: Partial<WorkshopConfigurationWriteRecord>;
      constraint: string;
    }>[] = [
      {
        overrides: { rootIntentHash: 'not-a-hash' },
        constraint: 'workshop_configurations_root_hash_format',
      },
      {
        overrides: { closureHash: 'A'.repeat(64) },
        constraint: 'workshop_configurations_closure_hash_format',
      },
      {
        overrides: { catalogHash: '0'.repeat(63) },
        constraint: 'workshop_configurations_catalog_hash_format',
      },
      {
        overrides: { rootIntentBytes: 0 },
        constraint: 'workshop_configurations_root_bytes_range',
      },
      {
        overrides: { closureBytes: MAX_CONFIGURATION_BYTES + 1 },
        constraint: 'workshop_configurations_closure_bytes_range',
      },
    ];

    for (const [index, invalidCase] of invalidCases.entries()) {
      await expectConstraint(inTransaction((transaction) => repository.insert(
        transaction,
        record(uuid(100 + index), ids.profileA, invalidCase.overrides),
      )), '23514', invalidCase.constraint);
    }
  });

  it('enforces V1 object envelopes, a resolved closure, and monotonic timestamps', async () => {
    const invalidCases: readonly Readonly<{
      overrides: Partial<WorkshopConfigurationWriteRecord>;
      constraint: string;
    }>[] = [
      {
        overrides: { rootIntentEnvelope: { schemaVersion: 2, data: {} } },
        constraint: 'workshop_configurations_root_intent_envelope',
      },
      {
        overrides: { lastValidClosureEnvelope: { schemaVersion: 2, data: {} } },
        constraint: 'workshop_configurations_last_valid_closure_envelope',
      },
      {
        overrides: {
          lastValidClosureEnvelope: {
            schemaVersion: 1,
            data: { status: 'failed' },
          },
        },
        constraint: 'workshop_configurations_last_valid_closure_envelope',
      },
    ];

    for (const [index, invalidCase] of invalidCases.entries()) {
      await expectConstraint(inTransaction((transaction) => repository.insert(
        transaction,
        record(uuid(200 + index), ids.profileA, invalidCase.overrides),
      )), '23514', invalidCase.constraint);
    }

    await expectConstraint(inTransaction(async (transaction) => {
      await transaction.insert(workshopConfigurations).values({
        ...record(uuid(210)),
        createdAt: new Date('2026-07-19T00:00:01.000Z'),
        updatedAt: new Date('2026-07-19T00:00:00.000Z'),
      });
    }), '23514', 'workshop_configurations_updated_after_created');
  });
});
