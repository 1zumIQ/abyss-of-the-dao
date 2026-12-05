import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { authoringDraftCodec } from '@daoyuan/domain/mod-content/draft';
import { createDraftFromRejectedSubmission } from '@daoyuan/editor/authoring/server/rejected-revision';
import { createDrizzleWorkshopReviewReadPersistence } from '@daoyuan/review/server/drizzle-read-persistence';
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
import { createStaticWorkshopValidationCatalogPort } from '@daoyuan/validation/testing/static-catalog';

import { packageReleaseAuthoringSnapshotCodec } from '@daoyuan/domain/submission/published-authoring-snapshot';
import { runValidationRuleset } from '@daoyuan/validation/server/runner';
import { activeWorkshopValidationRuleset } from '@daoyuan/rules/submission';
import { encodeValidationSnapshot, sha256CanonicalJson } from '@daoyuan/validation/server/canonical';
import { createDrizzleWorkshopValidationPersistence } from '@daoyuan/validation/server/drizzle-persistence';
import {
  createValidTrustedCatalog,
  createValidStoredValidationSnapshot,
  createTestEntryContentStore,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import { drizzleDraftAdmission } from '@daoyuan/editor/authoring/server/drizzle-draft-admission';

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
const submissionId = fixtureId(300);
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
  ageDays = 0,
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
      created_by_profile_id, created_at
    ) values (
      $1, $2, $3, $4, 7, $5, $6, $7::jsonb, $8, $9,
      statement_timestamp() - make_interval(days => $10)
    )
  `, [
    fixtureId(100 + index), target.packageRecordId, target.workItemId,
    target.draftId, encoded.envelope.data.sourceDraftHash,
    encoded.snapshotHash, JSON.stringify(encoded.envelope),
    payloadBytes ?? encoded.payloadBytes, actor.profileId, ageDays,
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
  testDatabase = await createWorkshopPGliteTestDatabase({ preparedTransactions: true });
  persistence = createDrizzleWorkshopValidationPersistence({
    blobEnvironment: 'preview',
    drafts: drizzleDraftAdmission,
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
  ])('preserves the editable snapshot $budget limit in admission', async ({ count, bytes }) => {
    for (let index = 0; index < count; index += 1) await insertSnapshot(index, bytes);
    await expect(prepare()).resolves.toMatchObject({ ok: true, value: { created: true } });
    const retained = await testDatabase.database.query<{ count: number; bytes: number }>(`
      select count(*)::int as count, sum(payload_bytes)::float8 as bytes
      from workshop_validation_snapshots
    `);
    expect(retained.rows[0].count).toBeLessThanOrEqual(32);
    expect(retained.rows[0].bytes).toBeLessThanOrEqual(256 * 1024 * 1024);
  });

  it('prunes the oldest snapshots of the Drafts it can lock, passing over one another transaction holds', async () => {
    const third = {
      packageRecordId: fixtureId(500), workItemId: fixtureId(501), draftId: fixtureId(502),
    };
    await seedDraft(third, 'third_snow');
    // In pruning order: eight expired snapshots of the held Draft, then twelve
    // of each other Draft, so the batch of sixteen takes a second window.
    const owners = [
      ...Array.from({ length: 8 }, () => historical),
      ...Array.from({ length: 12 }, () => current),
      ...Array.from({ length: 12 }, () => third),
    ];
    for (const [index, target] of owners.entries()) await insertSnapshot(index, undefined, target, 8);
    // A prepared transaction keeps the Draft's row lock after this single
    // connection moves on, as another transaction would.
    await testDatabase.database.exec(`
      begin;
      select draft_id from workshop_authoring_drafts
      where draft_id = '${historical.draftId}' for update;
      prepare transaction 'held_draft';
    `);
    try {
      await expect(transaction((tx) => persistence.admitRunPreparation(tx, {
        actor, draftId: current.draftId, expectedRevision: 7,
        rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
      }))).resolves.toMatchObject({ ok: true, value: { kind: 'admitted' } });
    } finally {
      await testDatabase.database.exec("rollback prepared 'held_draft'");
    }
    const retained = await testDatabase.database.query<{ draft_id: string; count: number }>(`
      select draft_id, count(*)::int as count from workshop_validation_snapshots group by draft_id
    `);
    expect(Object.fromEntries(retained.rows.map((row) => [row.draft_id, row.count]))).toEqual({
      [historical.draftId]: 8,
      [third.draftId]: 8,
    });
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
});

// This retained flow composes Validation, Review and Editor revision recovery
// while proving frozen submission evidence stays unchanged.
describe('retained submission evidence across Draft validation and revision', () => {
  it('preserves frozen submission evidence while new and rejected-revision Drafts validate', async () => {
    const prepared = await prepare(historical);
    if (!prepared.ok) throw new Error(prepared.code);
    for (let index = 0; index < 31; index += 1) await insertSnapshot(index);
    const started = await transaction((tx) => persistence.beginExecution(
      tx, prepared.value.validationRunId,
    ));
    if (!started.ok || started.value.kind !== 'active') throw new Error('Expected active execution');
    const execution = started.value.value;
    const report = await runValidationRuleset({
      validationRunId: execution.validationRunId,
      snapshotId: execution.snapshotId, snapshotHash: execution.snapshotHash,
      snapshot: execution.snapshot, registry: activeWorkshopValidationRuleset,
      entryContent: createTestEntryContentStore().resolver,
    });
    await expect(transaction((tx) => persistence.finalizeRun(tx, {
      execution, report,
    }))).resolves.toMatchObject({ ok: true });
    await expect(transaction(async (tx) => {
      const begun = await persistence.beginSubmission(tx, {
        actor, draftId: historical.draftId, expectedRevision: 7,
      });
      if (!begun.ok || begun.value.kind !== 'locked') throw new Error('Expected editable Draft');
      const loaded = await persistence.loadSubmissionCandidate(tx, {
        target: begun.value.target, catalogHash: (await catalog.readCurrent(tx)).catalogHash,
        registry: activeWorkshopValidationRuleset,
      });
      if (!loaded.ok) throw new Error(loaded.code);
      return persistence.promoteSubmission(tx, {
        actor, target: begun.value.target, candidate: loaded.value,
        submissionId, content: loaded.value.content,
      });
    })).resolves.toMatchObject({ ok: true });
    const review = createDrizzleWorkshopReviewReadPersistence();
    const readHistory = () => transaction((tx) => review.readSubmission(tx, submissionId));
    const original = await readHistory();
    expect(original).toMatchObject({
      ok: true, value: { workflowStatus: 'awaiting_review', validationSnapshot: execution.snapshot },
    });
    // Frozen submission evidence stays outside the editable Draft budget.
    await expect(prepare()).resolves.toMatchObject({
      ok: true, value: { created: true, run: { status: 'queued' } },
    });

    const reviewer: WorkshopActor = {
      profileId: fixtureId(400), publisherId: `pub_v1_${'c'.repeat(32)}`,
      status: 'active', roles: ['admin'],
    };
    await testDatabase.database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values ($1, $2, $3, 'reviewer', 'Reviewer')
    `, [reviewer.profileId, `dsk_v1_${'c'.repeat(64)}`, reviewer.publisherId]);
    await testDatabase.database.query(`
      insert into workshop_role_grants (role_grant_id, profile_id, role, grant_source)
      values ($1, $2, 'admin', 'bootstrap')
    `, [fixtureId(401), reviewer.profileId]);
    const detailsEnvelope = {
      schemaVersion: 1,
      data: { outcome: 'rejected', reason: 'Clarify the summary.', feedback: [] },
    };
    // Install a review decision fixture without importing Review internals;
    // database transition and immutability guards remain enabled.
    await testDatabase.database.transaction(async (tx) => {
      await tx.query(`
        insert into workshop_package_audit_events (
          event_id, package_record_id, event_type, actor_profile_id, details_envelope
        ) values ($1, $2, 'submission_review_rejected', $3, $4::jsonb)
      `, [fixtureId(403), historical.packageRecordId, reviewer.profileId,
        JSON.stringify({ schemaVersion: 1, data: { decisionId: fixtureId(402) } })]);
      await tx.query(`
        insert into workshop_review_decisions (
          decision_id, submission_id, package_record_id, outcome,
          reviewer_profile_id, reviewer_effective_role, details_envelope,
          details_hash, audit_event_id
        ) values ($1, $2, $3, 'rejected', $4, 'admin', $5::jsonb, $6, $7)
      `, [fixtureId(402), submissionId, historical.packageRecordId,
        reviewer.profileId, JSON.stringify(detailsEnvelope),
        sha256CanonicalJson(detailsEnvelope).sha256, fixtureId(403)]);
      await tx.query(`
        update workshop_package_version_workflows
        set status = 'rejected', completed_at = statement_timestamp(),
          updated_at = statement_timestamp() where work_item_id = $1
      `, [historical.workItemId]);
    });
    const revision = await transaction((tx) => createDraftFromRejectedSubmission(tx, {
      actor, submissionId, expectedSnapshotHash: execution.snapshotHash,
      workItemId: fixtureId(404), draftId: fixtureId(405),
    }));
    if (!revision.ok) throw new Error(revision.code);
    await expect(prepare(revision.value, 0)).resolves.toMatchObject({
      ok: true, value: { created: true, run: { status: 'queued' } },
    });
    const third = {
      packageRecordId: fixtureId(500), workItemId: fixtureId(501), draftId: fixtureId(502),
    };
    await seedDraft(third, 'third_snow');
    await expect(prepare(third)).resolves.toMatchObject({
      ok: true, value: { created: true, run: { status: 'queued' } },
    });
    const retained = await readHistory();
    if (!original.ok || !retained.ok) throw new Error('Expected readable frozen evidence');
    expect(retained.value.contentEnvelope).toEqual(original.value.contentEnvelope);
    expect(retained.value.validationSnapshot).toEqual(original.value.validationSnapshot);
    expect(retained.value.validationReportEnvelope).toEqual(original.value.validationReportEnvelope);
    await expect(testDatabase.database.query(`
      select count(*)::int as count from workshop_validation_snapshots where draft_id = $1
    `, [historical.draftId])).resolves.toMatchObject({ rows: [{ count: 32 }] });
    // The submitted snapshot leaves only with its submission.
    await expect(testDatabase.database.query(
      'delete from workshop_validation_snapshots where snapshot_id = $1', [execution.snapshotId],
    )).rejects.toThrow('Workshop submissions are immutable');
  });

});
