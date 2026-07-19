import { describe, expect, it } from '@jest/globals';

import {
  applyConfigurationNodeAction,
  configurationRootIntentCodec,
  MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
  MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
} from '@/modules/configuration/domain';
import { WorkshopIdentityError, type WorkshopActor } from '@/modules/identity/domain';
import {
  trustedCatalogSnapshotDataSchemaV1,
  type TrustedCatalogSnapshotDataV1,
  type TrustedPackageReleaseV1,
} from '@/modules/resolution/domain';

import type {
  WorkshopConfigurationRepository,
  WorkshopConfigurationStoredRecord,
} from './repository';
import { createWorkshopConfigurationService } from './service';
import { encodeConfigurationUpgradePlan } from './storage';

const profileId = '01890d57-02d8-7cc1-98a1-123456789ab1';
const configurationId = '01890d57-02d8-7cc1-98a1-123456789ab2';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow` as const;
const packageEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab3';
const addedEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab4';
const builtinEntryId = 'daoyuan.worldbook.core_lore';
const cardManifestHash = `sha256:${'c'.repeat(64)}`;

function databaseCursorTimestamp(value: Date): string {
  return value.toISOString().replace(/Z$/u, '000Z');
}

const actor: WorkshopActor = {
  profileId,
  publisherId,
  status: 'active',
  roles: [],
};
const bannedActor: WorkshopActor = { ...actor, status: 'banned' };

function release(
  version: string,
  artifactCharacter: string,
  entryIds: readonly string[],
  conflicts: Readonly<Record<string, string>> = {},
): TrustedPackageReleaseV1 {
  return {
    version,
    artifactSha256: artifactCharacter.repeat(64),
    blobIds: [],
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts,
    entries: entryIds.map((entryId, index) => ({
      entryId,
      kind: 'worldbook' as const,
      defaultEnabled: index === 0,
    })),
  };
}

function catalog(releases: readonly TrustedPackageReleaseV1[] = []): TrustedCatalogSnapshotDataV1 {
  return trustedCatalogSnapshotDataSchemaV1.parse({
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }, {
        id: 'daoyuan.worldbook.core',
        required: false,
        dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
        conflicts: {},
        entries: [{
          entryId: builtinEntryId,
          kind: 'worldbook',
          defaultEnabled: true,
        }],
      }],
    }],
    packages: releases.length === 0 ? [] : [{
      availability: 'available',
      id: packageId,
      type: 'mod',
      releases,
    }],
  });
}

function repository() {
  const records = new Map<string, WorkshopConfigurationStoredRecord>();
  let replaceCalls = 0;
  let insertCalls = 0;
  let deleteCalls = 0;
  let usageOverride: Readonly<{
    activeConfigurationCount: number;
    persistedEnvelopeBytes: number;
  }> | null = null;
  const port: WorkshopConfigurationRepository<undefined> = {
    async listOwnedPage(_transaction, ownerProfileId, input) {
      const owned = [...records.values()]
        .filter((record) => record.ownerProfileId === ownerProfileId)
        .sort((left, right) => (
          right.updatedAt.getTime() - left.updatedAt.getTime()
          || left.configurationId.localeCompare(right.configurationId)
        ));
      const start = input.after
        ? owned.findIndex((record) => (
            databaseCursorTimestamp(record.updatedAt) === input.after?.updatedAt
            && record.configurationId === input.after.configurationId
          )) + 1
        : 0;
      const selected = owned.slice(start, start + input.limit);
      const hasMore = owned.length > start + input.limit;
      return {
        records: selected.map((record) => ({
          configurationId: record.configurationId,
          revision: record.revision,
          coreVersion: record.coreVersion,
          cardManifestHash: record.cardManifestHash,
          enabledComponentCount: record.enabledComponentCount,
          activePackageCount: record.activePackageCount,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        })),
        nextPosition: hasMore && selected.length > 0 ? {
          updatedAt: databaseCursorTimestamp(selected.at(-1)!.updatedAt),
          configurationId: selected.at(-1)!.configurationId,
        } : null,
      };
    },
    async readOwnedUsage(_transaction, ownerProfileId) {
      if (usageOverride) return usageOverride;
      const owned = [...records.values()]
        .filter((record) => record.ownerProfileId === ownerProfileId);
      return {
        activeConfigurationCount: owned.length,
        persistedEnvelopeBytes: owned.reduce(
          (total, record) => total + record.rootIntentBytes + record.closureBytes,
          0,
        ),
      };
    },
    async findOwned(_transaction, ownerProfileId, id) {
      const record = records.get(id);
      return record?.ownerProfileId === ownerProfileId ? record : null;
    },
    async insert(_transaction, value) {
      insertCalls += 1;
      const now = new Date('2026-07-19T00:00:00.000Z');
      const record = { ...value, createdAt: now, updatedAt: now };
      records.set(record.configurationId, record);
      return record;
    },
    async replaceIfRevision(_transaction, input) {
      replaceCalls += 1;
      const current = records.get(input.configurationId);
      if (
        !current
        || current.ownerProfileId !== input.ownerProfileId
        || current.revision !== input.expectedRevision
      ) return null;
      const record = {
        ...current,
        ...input.replacement,
        revision: input.expectedRevision + 1,
        updatedAt: new Date('2026-07-19T00:01:00.000Z'),
      };
      records.set(record.configurationId, record);
      return record;
    },
    async deleteIfRevision(_transaction, input) {
      deleteCalls += 1;
      const current = records.get(input.configurationId);
      if (
        !current
        || current.ownerProfileId !== input.ownerProfileId
        || current.revision !== input.expectedRevision
      ) return false;
      records.delete(input.configurationId);
      return true;
    },
  };
  return {
    port,
    records,
    setUsageOverride(value: typeof usageOverride) { usageOverride = value; },
    get insertCalls() { return insertCalls; },
    get replaceCalls() { return replaceCalls; },
    get deleteCalls() { return deleteCalls; },
  };
}

function fixture(initialCatalog: TrustedCatalogSnapshotDataV1) {
  const storage = repository();
  let currentCatalog = initialCatalog;
  let catalogReads = 0;
  const service = createWorkshopConfigurationService<undefined>({
    repository: storage.port,
    catalog: {
      async readCurrent() {
        catalogReads += 1;
        return currentCatalog;
      },
    },
    presentation: { project: async () => ({ nodes: [] }) },
    generateId: () => configurationId,
  });
  return {
    service,
    storage,
    setCatalog(value: TrustedCatalogSnapshotDataV1) { currentCatalog = value; },
    get catalogReads() { return catalogReads; },
  };
}

const createCommand = (cardDataName = '《道渊》v5.2') => ({
  schemaVersion: 1 as const,
  data: { cardDataName },
});

describe('Workshop configuration service', () => {
  it('builds the server-owned CardManifest baseline and persists canonical exact state', async () => {
    const test = fixture(catalog());
    const created = await test.service.create(actor, undefined, createCommand());

    expect(created.configuration).toMatchObject({
      configurationId,
      revision: 0,
      coreVersion: '5.2.0',
      enabledComponentCount: 2,
      activePackageCount: 0,
    });
    expect(created.configuration.rootIntent.data).toMatchObject({
      enabledComponentIds: ['daoyuan.worldbook.core'],
      disabledComponentIds: [],
    });
    expect(created.configuration.lastValidClosure.data.entryStates).toContainEqual(
      expect.objectContaining({ entryId: builtinEntryId, enabled: true }),
    );
    expect(test.storage.records.get(configurationId)?.rootIntentHash).toMatch(/^[0-9a-f]{64}$/u);
  });

  it('returns resolver issues for an unknown card name without creating state', async () => {
    const test = fixture(catalog());
    await expect(test.service.create(
      actor,
      undefined,
      createCommand('unknown card'),
    )).rejects.toMatchObject({
      code: 'CONFIGURATION_RESOLUTION_FAILED',
      issues: [expect.objectContaining({ code: 'CARD_NAME_UNRECOGNIZED' })],
    });
    expect(test.storage.records.size).toBe(0);
  });

  it('allows banned reads but rejects every configuration mutation', async () => {
    const test = fixture(catalog());
    await test.service.create(actor, undefined, createCommand());
    await expect(test.service.list(bannedActor, undefined)).resolves.toMatchObject({
      configurations: [expect.objectContaining({ configurationId })],
      nextCursor: null,
    });
    await expect(test.service.get(bannedActor, undefined, configurationId)).resolves.toBeDefined();
    await expect(test.service.create(
      bannedActor,
      undefined,
      createCommand(),
    )).rejects.toBeInstanceOf(WorkshopIdentityError);
  });

  it('returns an opaque bounded page cursor with owner-wide quota usage', async () => {
    const test = fixture(catalog());
    await test.service.create(actor, undefined, createCommand());
    const firstRecord = test.storage.records.get(configurationId)!;
    const olderConfigurationId = '01890d57-02d8-7cc1-98a1-123456789ab5';
    test.storage.records.set(configurationId, {
      ...firstRecord,
      updatedAt: new Date('2026-07-19T00:02:00.000Z'),
    });
    test.storage.records.set(olderConfigurationId, {
      ...firstRecord,
      configurationId: olderConfigurationId,
      updatedAt: new Date('2026-07-19T00:01:00.000Z'),
    });

    const firstPage = await test.service.list(actor, undefined, {
      schemaVersion: 1,
      data: { cursor: null, limit: 1 },
    });
    expect(firstPage).toMatchObject({
      configurations: [{ configurationId }],
      quota: { activeConfigurationCount: 2 },
    });
    expect(firstPage.nextCursor).toEqual(expect.any(String));

    await expect(test.service.list(actor, undefined, {
      schemaVersion: 1,
      data: { cursor: firstPage.nextCursor, limit: 1 },
    })).resolves.toMatchObject({
      configurations: [{ configurationId: olderConfigurationId }],
      nextCursor: null,
    });
  });

  it('keeps the last valid closure and revision when a patch conflicts', async () => {
    const incompatible = release(
      '1.0.0',
      'a',
      [packageEntryId],
      { 'daoyuan.worldbook.core': '>=5.2.0 <6.0.0' },
    );
    const test = fixture(catalog([incompatible]));
    const created = await test.service.create(actor, undefined, createCommand());
    const before = test.storage.records.get(configurationId)!;
    const rootIntent = {
      ...created.configuration.rootIntent.data,
      packages: [{ id: packageId, selection: { kind: 'solve' as const } }],
      entryPolicies: [
        ...created.configuration.rootIntent.data.entryPolicies,
        { ownerId: packageId, policy: { kind: 'reset-to-defaults' as const } },
      ],
    };

    await expect(test.service.patch(actor, undefined, {
      schemaVersion: 1,
      data: {
        configurationId,
        expectedRevision: 0,
        rootIntent: configurationRootIntentCodec.encode(rootIntent),
      },
    })).rejects.toMatchObject({ code: 'CONFIGURATION_RESOLUTION_FAILED' });
    expect(test.storage.replaceCalls).toBe(0);
    expect(test.storage.records.get(configurationId)).toEqual(before);
  });

  it('pins ordinary patches and upgrades only through a hash-bound plan', async () => {
    const v1 = release('1.0.0', 'a', [packageEntryId]);
    const v2 = {
      ...release('2.0.0', 'b', [packageEntryId, addedEntryId]),
      dependencies: {
        'daoyuan.core': '>=5.2.0 <6.0.0',
        'daoyuan.worldbook.core': '>=5.2.0 <6.0.0',
      },
    };
    const v3 = {
      ...release('3.0.0', 'c', [packageEntryId, addedEntryId]),
      dependencies: v2.dependencies,
    };
    const test = fixture(catalog([v1]));
    const created = await test.service.create(actor, undefined, createCommand());
    const enabled = await test.service.patch(actor, undefined, {
      schemaVersion: 1,
      data: {
        configurationId,
        expectedRevision: 0,
        rootIntent: configurationRootIntentCodec.encode({
          ...created.configuration.rootIntent.data,
          packages: [{ id: packageId, selection: { kind: 'solve' } }],
          entryPolicies: [
            ...created.configuration.rootIntent.data.entryPolicies,
            { ownerId: packageId, policy: { kind: 'reset-to-defaults' } },
          ],
        }),
      },
    });
    expect(enabled.configuration.lastValidClosure.data.packages[0]?.version).toBe('1.0.0');

    test.setCatalog(catalog([v1, v2]));
    const ordinary = await test.service.patch(actor, undefined, {
      schemaVersion: 1,
      data: {
        configurationId,
        expectedRevision: 1,
        rootIntent: enabled.configuration.rootIntent,
      },
    });
    expect(ordinary.configuration.lastValidClosure.data.packages[0]?.version).toBe('1.0.0');

    const plan = await test.service.planUpgrade(actor, undefined, {
      schemaVersion: 1,
      data: { configurationId, expectedRevision: 2, packageIds: [packageId] },
    });
    expect(plan.plan.data).toMatchObject({
      configurationId,
      baseRevision: 2,
      baseClosureHash: ordinary.configuration.closureHash,
      changes: [{
        kind: 'version_changed',
        fromVersion: '1.0.0',
        toVersion: '2.0.0',
        entryMigrations: [
          expect.objectContaining({ status: 'preserved', entryId: packageEntryId }),
          expect.objectContaining({ status: 'added', entryId: addedEntryId }),
        ],
      }],
      graphDiff: {
        loadOrder: {
          before: ordinary.configuration.lastValidClosure.data.loadOrder,
          after: ordinary.configuration.lastValidClosure.data.loadOrder,
          changed: false,
        },
        dependencies: {
          added: [{
            declaredBy: { kind: 'package', id: packageId },
            target: { kind: 'component', id: 'daoyuan.worldbook.core' },
            range: '>=5.2.0 <6.0.0',
          }],
          removed: [],
        },
        conflicts: { added: [], removed: [] },
      },
    });
    const graphTamperedHash = encodeConfigurationUpgradePlan({
      ...plan.plan.data,
      graphDiff: {
        ...plan.plan.data.graphDiff,
        conflicts: {
          added: [{
            declaredBy: { kind: 'package', id: packageId },
            target: { kind: 'component', id: 'daoyuan.worldbook.core' },
            range: '^5.2.0',
          }],
          removed: [],
        },
      },
    }).sha256;
    expect(graphTamperedHash).not.toBe(plan.planHash);

    test.setCatalog(catalog([v1, v2, v3]));
    await expect(test.service.applyUpgrade(actor, undefined, {
      schemaVersion: 1,
      data: {
        configurationId,
        expectedRevision: 2,
        packageIds: [packageId],
        expectedPlanHash: plan.planHash,
      },
    })).rejects.toMatchObject({ code: 'UPGRADE_PLAN_STALE' });
    expect(test.storage.records.get(configurationId)?.revision).toBe(2);

    test.setCatalog(catalog([v1, v2]));
    test.storage.setUsageOverride({
      activeConfigurationCount: 1,
      persistedEnvelopeBytes: MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
    });
    await expect(test.service.applyUpgrade(actor, undefined, {
      schemaVersion: 1,
      data: {
        configurationId,
        expectedRevision: 2,
        packageIds: [packageId],
        expectedPlanHash: plan.planHash,
      },
    })).rejects.toMatchObject({ code: 'CONFIGURATION_QUOTA_EXCEEDED' });
    expect(test.storage.records.get(configurationId)?.revision).toBe(2);

    test.storage.setUsageOverride(null);
    const applied = await test.service.applyUpgrade(actor, undefined, {
      schemaVersion: 1,
      data: {
        configurationId,
        expectedRevision: 2,
        packageIds: [packageId],
        expectedPlanHash: plan.planHash,
      },
    });
    expect(applied.configuration).toMatchObject({ revision: 3 });
    expect(applied.configuration.lastValidClosure.data.packages[0]?.version).toBe('2.0.0');
  });

  it('keeps disabled packages out of candidates and re-enables the same immutable release', async () => {
    const v1 = release('1.0.0', 'a', [packageEntryId]);
    const test = fixture(catalog([v1]));
    const created = await test.service.create(actor, undefined, createCommand());
    const enabled = await test.service.patch(actor, undefined, {
      schemaVersion: 1,
      data: {
        configurationId,
        expectedRevision: 0,
        rootIntent: configurationRootIntentCodec.encode({
          ...created.configuration.rootIntent.data,
          packages: [{ id: packageId, selection: { kind: 'solve' } }],
          entryPolicies: [
            ...created.configuration.rootIntent.data.entryPolicies,
            { ownerId: packageId, policy: { kind: 'reset-to-defaults' } },
          ],
        }),
      },
    });

    const disabled = await test.service.patch(actor, undefined, {
      schemaVersion: 1,
      data: {
        configurationId,
        expectedRevision: 1,
        rootIntent: configurationRootIntentCodec.encode(
          applyConfigurationNodeAction(
            enabled.configuration.rootIntent.data,
            enabled.configuration.lastValidClosure.data,
            { kind: 'package', id: packageId, enabled: false },
          ),
        ),
      },
    });
    expect(disabled.configuration.lastValidClosure.data.packages).toEqual([]);
    expect(disabled.configuration.lastValidClosure.data.disabledPackages).toEqual([
      expect.objectContaining({
        id: packageId,
        version: '1.0.0',
        artifactSha256: v1.artifactSha256,
      }),
    ]);
    expect(disabled.configuration.rootIntent.data.candidateSelections).toEqual([]);

    const reenabled = await test.service.patch(actor, undefined, {
      schemaVersion: 1,
      data: {
        configurationId,
        expectedRevision: 2,
        rootIntent: configurationRootIntentCodec.encode(
          applyConfigurationNodeAction(
            disabled.configuration.rootIntent.data,
            disabled.configuration.lastValidClosure.data,
            { kind: 'package', id: packageId, enabled: true },
          ),
        ),
      },
    });
    expect(reenabled.configuration.lastValidClosure.data.packages).toEqual([
      expect.objectContaining({
        id: packageId,
        version: '1.0.0',
        artifactSha256: v1.artifactSha256,
      }),
    ]);
    expect(reenabled.configuration.lastValidClosure.data.entryStates).toContainEqual(
      expect.objectContaining({
        entryId: packageEntryId,
        enabled: true,
      }),
    );
  });

  it('forces the highest compatible release on first enable despite a client pin', async () => {
    const v1 = release('1.0.0', 'a', [packageEntryId]);
    const v2 = release('2.0.0', 'b', [packageEntryId, addedEntryId]);
    const test = fixture(catalog([v1, v2]));
    const created = await test.service.create(actor, undefined, createCommand());

    const enabled = await test.service.patch(actor, undefined, {
      schemaVersion: 1,
      data: {
        configurationId,
        expectedRevision: 0,
        rootIntent: configurationRootIntentCodec.encode({
          ...created.configuration.rootIntent.data,
          packages: [{
            id: packageId,
            selection: {
              kind: 'pin',
              version: v1.version,
              artifactSha256: v1.artifactSha256,
            },
          }],
          entryPolicies: [
            ...created.configuration.rootIntent.data.entryPolicies,
            { ownerId: packageId, policy: { kind: 'reset-to-defaults' } },
          ],
        }),
      },
    });

    expect(enabled.configuration.lastValidClosure.data.packages).toEqual([
      expect.objectContaining({
        id: packageId,
        version: '2.0.0',
        artifactSha256: v2.artifactSha256,
      }),
    ]);
    expect(enabled.configuration.rootIntent.data.packages).toEqual([{
      id: packageId,
      selection: {
        kind: 'pin',
        version: '2.0.0',
        artifactSha256: v2.artifactSha256,
      },
    }]);
  });

  it('rejects a byte-growing patch when aggregate profile usage is at quota', async () => {
    const v1 = release('1.0.0', 'a', [packageEntryId]);
    const test = fixture(catalog([v1]));
    const created = await test.service.create(actor, undefined, createCommand());
    test.storage.setUsageOverride({
      activeConfigurationCount: 1,
      persistedEnvelopeBytes: MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
    });

    await expect(test.service.patch(actor, undefined, {
      schemaVersion: 1,
      data: {
        configurationId,
        expectedRevision: 0,
        rootIntent: configurationRootIntentCodec.encode({
          ...created.configuration.rootIntent.data,
          packages: [{ id: packageId, selection: { kind: 'solve' } }],
          entryPolicies: [
            ...created.configuration.rootIntent.data.entryPolicies,
            { ownerId: packageId, policy: { kind: 'reset-to-defaults' } },
          ],
        }),
      },
    })).rejects.toMatchObject({ code: 'CONFIGURATION_QUOTA_EXCEEDED' });
    expect(test.storage.replaceCalls).toBe(0);
    expect(test.storage.records.get(configurationId)?.revision).toBe(0);
  });

  it('rejects an exhausted revision before catalog reads or CAS', async () => {
    const test = fixture(catalog());
    const created = await test.service.create(actor, undefined, createCommand());
    const record = test.storage.records.get(configurationId)!;
    test.storage.records.set(configurationId, {
      ...record,
      revision: Number.MAX_SAFE_INTEGER,
    });
    const readsBefore = test.catalogReads;

    await expect(test.service.patch(actor, undefined, {
      schemaVersion: 1,
      data: {
        configurationId,
        expectedRevision: Number.MAX_SAFE_INTEGER,
        rootIntent: created.configuration.rootIntent,
      },
    })).rejects.toMatchObject({
      code: 'CONFIGURATION_REVISION_EXHAUSTED',
      currentRevision: Number.MAX_SAFE_INTEGER,
    });
    expect(test.catalogReads).toBe(readsBefore);
    expect(test.storage.replaceCalls).toBe(0);
  });

  it('enforces owner-wide count and persisted envelope quotas before insert', async () => {
    const rejected = fixture(catalog());
    rejected.storage.setUsageOverride({
      activeConfigurationCount: MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
      persistedEnvelopeBytes: 0,
    });

    await expect(rejected.service.create(
      actor,
      undefined,
      createCommand(),
    )).rejects.toMatchObject({ code: 'CONFIGURATION_QUOTA_EXCEEDED' });
    expect(rejected.storage.insertCalls).toBe(0);
    expect(rejected.catalogReads).toBe(0);

    const measured = fixture(catalog());
    await measured.service.create(actor, undefined, createCommand());
    const stored = measured.storage.records.get(configurationId)!;
    const baselineBytes = stored.rootIntentBytes + stored.closureBytes;

    const boundary = fixture(catalog());
    boundary.storage.setUsageOverride({
      activeConfigurationCount: MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE - 1,
      persistedEnvelopeBytes:
        MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES - baselineBytes,
    });
    await expect(boundary.service.create(
      actor,
      undefined,
      createCommand(),
    )).resolves.toBeDefined();
    expect(boundary.storage.insertCalls).toBe(1);

    const byteRejected = fixture(catalog());
    byteRejected.storage.setUsageOverride({
      activeConfigurationCount: 0,
      persistedEnvelopeBytes:
        MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES - baselineBytes + 1,
    });
    await expect(byteRejected.service.create(
      actor,
      undefined,
      createCommand(),
    )).rejects.toMatchObject({ code: 'CONFIGURATION_QUOTA_EXCEEDED' });
    expect(byteRejected.storage.insertCalls).toBe(0);
  });

  it('deletes only the exact owned revision and returns the released lifecycle identity', async () => {
    const test = fixture(catalog());
    await test.service.create(actor, undefined, createCommand());

    await expect(test.service.delete(actor, undefined, {
      schemaVersion: 1,
      data: { configurationId, expectedRevision: 1 },
    })).rejects.toMatchObject({
      code: 'CONFIGURATION_REVISION_CONFLICT',
      currentRevision: 0,
    });
    expect(test.storage.deleteCalls).toBe(0);

    await expect(test.service.delete(actor, undefined, {
      schemaVersion: 1,
      data: { configurationId, expectedRevision: 0 },
    })).resolves.toEqual({ configurationId, deletedRevision: 0 });
    expect(test.storage.deleteCalls).toBe(1);
    expect(test.storage.records.has(configurationId)).toBe(false);
  });

  it('fails a malformed opaque list cursor before repository access', async () => {
    const test = fixture(catalog());
    await expect(test.service.list(actor, undefined, {
      schemaVersion: 1,
      data: { cursor: 'not_canonical_json', limit: 20 },
    })).rejects.toMatchObject({ code: 'CONFIGURATION_LIST_CURSOR_INVALID' });
    expect(test.storage.records.size).toBe(0);
  });
});
