import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { authoringDraftCodec } from '@daoyuan/domain/mod-content/draft';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopAuthoringDrafts,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopUnpublishedQuotaAllocations,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';
import { createStaticWorkshopValidationCatalogPort } from '../../testing/static-catalog';

import { packageReleaseAuthoringSnapshotCodec } from '@daoyuan/domain/submission/published-authoring-snapshot';
import { activeWorkshopValidationRuleset } from '@daoyuan/rules/submission';
import { encodeValidationSnapshot, sha256CanonicalJson } from './canonical';
import { createDrizzleWorkshopValidationPersistence } from './drizzle-persistence';
import {
  createValidTrustedCatalog,
  createValidStoredValidationSnapshot,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aa0',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const fixtureId = (index: number) => (
  `01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`
);
const historical = validationTestIds;
const current = {
  packageRecordId: fixtureId(1),
  workItemId: fixtureId(2),
  draftId: fixtureId(3),
};
let sequence: number;
let testDatabase: WorkshopPGliteTestDatabase;
let persistence: ReturnType<typeof createDrizzleWorkshopValidationPersistence>;
const catalog = createStaticWorkshopValidationCatalogPort<WorkshopDatabaseTransaction>(
  createValidTrustedCatalog(),
);

function transaction<T>(operation: (tx: WorkshopDatabaseTransaction) => Promise<T>) {
  return testDatabase.execute((database) => database.transaction(operation));
}

async function seedDraft(target: typeof current, slug: string) {
  const envelope = authoringDraftCodec.encode(createValidStoredValidationSnapshot().draft.data);
  const encoded = sha256CanonicalJson(envelope);
  const payloadBytes = Buffer.byteLength(encoded.canonicalJson);
  await transaction(async (tx) => {
    await tx.insert(workshopPackages).values({
      packageRecordId: target.packageRecordId,
      type: 'mod', slug, ownerProfileId: actor.profileId,
      publisherId: actor.publisherId, createdByProfileId: actor.profileId,
    });
    await tx.insert(workshopPackageVersionWorkflows).values({
      workItemId: target.workItemId, packageRecordId: target.packageRecordId,
      status: 'draft', createdByProfileId: actor.profileId,
    });
    await tx.insert(workshopAuthoringDrafts).values({
      draftId: target.draftId, workItemId: target.workItemId, revision: 7,
      contentEnvelope: envelope, contentHash: encoded.sha256, payloadBytes,
      baseContentHash: encoded.sha256, basePayloadBytes: payloadBytes,
      createdByProfileId: actor.profileId, updatedByProfileId: actor.profileId,
    });
    await tx.insert(workshopUnpublishedQuotaAllocations).values({
      packageRecordId: target.packageRecordId, workItemId: target.workItemId,
      contentOwnerProfileId: actor.profileId, contentBytes: payloadBytes,
    });
  });
}

async function insertSnapshot(
  index: number,
  payloadBytes?: number,
  target: typeof current = historical,
) {
  const historicalCatalog = createValidTrustedCatalog();
  historicalCatalog.cardManifests[0].cardManifestHash = (
    `sha256:${index.toString(16).padStart(64, '0')}`
  );
  const encoded = encodeValidationSnapshot({
    ...createValidStoredValidationSnapshot({ catalog: historicalCatalog }),
    packageRecordId: target.packageRecordId,
    workItemId: target.workItemId,
    draftId: target.draftId,
    packageId: target.packageRecordId === historical.packageRecordId
      ? historical.packageId
      : `mod:${actor.publisherId}.new_snow`,
  });
  // Byte-budget fixtures exercise persisted byte accounting without allocating
  // hundreds of MiB. Both INSERT lineage and quota triggers remain enabled.
  return testDatabase.database.query(`
    insert into workshop_validation_snapshots (
      snapshot_id, package_record_id, work_item_id, draft_id, revision,
      source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
      created_by_profile_id
    ) values ($1, $2, $3, $4, 7, $5, $6, $7::jsonb, $8, $9)
  `, [
    fixtureId(100 + index), target.packageRecordId, target.workItemId,
    target.draftId, encoded.envelope.data.sourceDraftHash,
    encoded.snapshotHash, JSON.stringify(encoded.envelope),
    payloadBytes ?? encoded.payloadBytes, actor.profileId,
  ]);
}

async function prepare(
  target: typeof current = current,
  revision = 7,
  validationCatalog = catalog,
) {
  return transaction(async (tx) => {
    const trustedCatalog = await validationCatalog.readCurrent(tx);
    const admission = await persistence.admitRunPreparation(tx, {
      actor, draftId: target.draftId, expectedRevision: revision,
      catalogHash: trustedCatalog.catalogHash,
      rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
    });
    if (!admission.ok) return admission;
    if (admission.value.kind !== 'admitted') throw new Error('Expected fresh admission');
    return persistence.prepareRun(tx, {
      actor, draftId: target.draftId, expectedRevision: revision,
      snapshotId: fixtureId(sequence++), validationRunId: fixtureId(sequence++),
      catalog: trustedCatalog, registry: activeWorkshopValidationRuleset,
      admission: admission.value,
    });
  });
}

beforeEach(async () => {
  sequence = 200;
  testDatabase = await createWorkshopPGliteTestDatabase();
  persistence = createDrizzleWorkshopValidationPersistence({
    blobEnvironment: 'preview',
    // These rows contain a complete base Draft and no Editor slices; this suite
    // exercises Validation quota admission rather than Editor materialization.
    readMaterializedDraft: async (_transaction, draft) => {
      const decoded = authoringDraftCodec.decode(draft.contentEnvelope);
      return { envelope: authoringDraftCodec.encode(decoded.data), data: decoded.data };
    },
    releaseAuthoringSnapshotDecoder: {
      decode: (persisted: unknown) => packageReleaseAuthoringSnapshotCodec.decode(persisted).data,
    },
  });
  await testDatabase.database.query(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values ($1, $2, $3, 'snow', 'Snow');
  `, [actor.profileId, `dsk_v1_${'b'.repeat(64)}`, actor.publisherId]);
  await testDatabase.database.query(
    'insert into workshop_profile_usage (profile_id) values ($1)', [actor.profileId],
  );
  await seedDraft(historical, 'snow');
  await seedDraft(current, 'new_snow');
  await testDatabase.database.query(`
    insert into workshop_package_entry_identities (entry_id, package_record_id)
    values ($1, $2)
  `, [historical.entryId.slice('entry_'.length), historical.packageRecordId]);
});

afterEach(async () => { await testDatabase.close(); });

describe('editable Draft validation snapshot quotas', () => {
  it('admits thirteen queued runs for the same profile without a rate window', async () => {
    for (let index = 0; index < 13; index += 1) {
      const target = {
        packageRecordId: fixtureId(1000 + index * 3),
        workItemId: fixtureId(1001 + index * 3),
        draftId: fixtureId(1002 + index * 3),
      };
      await seedDraft(target, `batch_${index}`);
      await expect(prepare(target)).resolves.toMatchObject({
        ok: true, value: { created: true, run: { status: 'queued' } },
      });
    }
    await expect(testDatabase.database.query(`
      select count(*)::int as count from workshop_validation_runs
      where created_by_profile_id = $1 and status = 'queued'
    `, [actor.profileId])).resolves.toMatchObject({ rows: [{ count: 13 }] });
  });

  it.each([
    { budget: 'count', count: 32, bytes: undefined },
    { budget: 'bytes', count: 16, bytes: 16 * 1024 * 1024 },
  ])('preserves the editable snapshot $budget limit in admission and SQL', async ({ count, bytes }) => {
    for (let index = 0; index < count; index += 1) await insertSnapshot(index, bytes);
    await expect(insertSnapshot(50)).rejects.toThrow('retention quota exceeded');
    await expect(prepare()).resolves.toMatchObject({ ok: true, value: { created: true } });
    const retained = await testDatabase.database.query<{ count: number; bytes: number }>(`
      select count(*)::int as count, sum(payload_bytes)::float8 as bytes
      from workshop_validation_snapshots
    `);
    expect(retained.rows[0].count).toBeLessThanOrEqual(32);
    expect(retained.rows[0].bytes).toBeLessThanOrEqual(256 * 1024 * 1024);
  });

  it('rejects an oversized canonical snapshot before persisting a run', async () => {
    const largeCatalog = createValidTrustedCatalog();
    largeCatalog.packages.push({
      id: `mod:${actor.publisherId}.large_catalog`,
      type: 'mod',
      availability: 'available',
      releases: [{
        contentVersion: 1,
        version: '1.0.0',
        availability: 'available',
        artifactSha256: 'a'.repeat(64),
        blobIds: Array.from({ length: 230_000 }, (_, index) => (
          `sha256:${index.toString(16).padStart(64, '0')}`
        )),
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
        entries: [],
      }],
    });
    const largeCatalogPort = createStaticWorkshopValidationCatalogPort<WorkshopDatabaseTransaction>(
      largeCatalog,
    );
    await expect(prepare(current, 7, largeCatalogPort)).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED',
    });
    await expect(testDatabase.database.query(`
      select
        (select count(*)::int from workshop_validation_snapshots) as snapshots,
        (select count(*)::int from workshop_validation_runs) as runs
    `)).resolves.toMatchObject({ rows: [{ snapshots: 0, runs: 0 }] });
  });

  it('preserves the SQL single-snapshot 16 MiB limit', async () => {
    await expect(insertSnapshot(0, 16 * 1024 * 1024 + 1))
      .rejects.toThrow('retention quota exceeded');
    await expect(insertSnapshot(1, 16 * 1024 * 1024)).resolves.toBeDefined();
  });
});
