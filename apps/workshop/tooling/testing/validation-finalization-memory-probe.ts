import assert from 'node:assert/strict';

import {
  authoringDraftCodec,
  authoringDraftDataSchema,
  materializedAuthoringDraftDataSchema,
} from '@daoyuan/domain/mod-content';
import {
  createValidTrustedCatalog,
  createValidValidationDraft,
  createStoredValidationSnapshot,
  createTestEntryContentStore,
  createValidValidationSnapshot,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import {
  workshopAuthoringDrafts,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopUnpublishedQuotaAllocations,
  workshopValidationRuns,
  WORKSHOP_VALIDATION_MAX_SNAPSHOT_BYTES,
} from '@daoyuan/database/workshop/schema';
import {
  createWorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import { packageReleaseAuthoringSnapshotCodec } from '@daoyuan/domain/submission/published-authoring-snapshot';
import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import { activeWorkshopValidationRuleset } from '@daoyuan/rules/submission';
import { createDrizzleWorkshopValidationPersistence } from '@daoyuan/validation/server/drizzle-persistence';
import { encodeValidationSnapshot } from '@daoyuan/validation/server/canonical';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import { createStaticWorkshopValidationCatalogPort } from '@daoyuan/validation/testing/static-catalog';
import { createWorkshopValidationService } from '@daoyuan/validation/server/service';
import { readMaterializedAuthoringDraft } from '@daoyuan/editor/drafts/drizzle-draft-slices';

const profileId = '01890d57-02d8-7cc1-98a1-123456789aa0';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const workflowRunId = 'validation:finalization-memory-probe';
const claimToken = '01890d57-02d8-7cc1-98a1-123456789aa1';
const shape = process.argv[2];
assert(shape === 'control' || shape === 'large');

const testDatabase = await createWorkshopPGliteTestDatabase();

function transaction<Result>(
  operation: (tx: WorkshopDatabaseTransaction) => Promise<Result>,
) {
  return testDatabase.execute((database) => database.transaction(operation));
}

const entryIds = Array.from({ length: shape === 'large' ? 6 : 1 }, (_, index) => (
  `entry_01890d57-02d8-7cc1-98a1-${(0xabd0 + index).toString(16).padStart(12, '0')}`
));
async function seedFixture() {
  const baseDraft = createValidValidationDraft();
  const firstEntry = baseDraft.entries[validationTestIds.entryId];
  assert(firstEntry?.type === 'worldbook');
  const draft = materializedAuthoringDraftDataSchema.parse({
    ...baseDraft,
    entries: Object.fromEntries(entryIds.map((entryId, index) => {
      const prefix = `inert-${index}-`;
      const content = shape === 'large'
        ? prefix + 'x'.repeat(2_750_000 - prefix.length)
        : `${prefix}small worldbook`;
      return [entryId, {
        ...firstEntry,
        content: {
          ...firstEntry.content,
          displayName: `Inert entry ${index}`,
          worldbook: {
            ...firstEntry.content.worldbook,
            id: index,
            comment: `Inert entry ${index}`,
            content,
          },
        },
      }];
    })),
    ordering: { ...baseDraft.ordering, worldbookOrder: entryIds },
  });
  // Worldbook-only content is identical in its materialized and stored forms.
  const draftEnvelope = authoringDraftCodec.encode(authoringDraftDataSchema.parse(draft));
  const { sha256: draftHash, payloadBytes: draftPayloadBytes } = canonicalJsonIdentity(draftEnvelope);
  const snapshot = {
    ...createStoredValidationSnapshot(createValidValidationSnapshot({ draft })).snapshot,
    packageType: 'dlc' as const,
    packageId: 'dlc:daoyuan.snow',
  };
  const encodedSnapshot = encodeValidationSnapshot(snapshot);
  assert(encodedSnapshot.payloadBytes <= WORKSHOP_VALIDATION_MAX_SNAPSHOT_BYTES);

  await testDatabase.database.query(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values ($1, $2, $3, 'snow', 'Snow');
  `, [profileId, `dsk_v1_${'b'.repeat(64)}`, publisherId]);
  await testDatabase.database.query(
    'insert into workshop_profile_usage (profile_id) values ($1)', [profileId],
  );
  await transaction(async (tx) => {
    await tx.insert(workshopPackages).values({
      packageRecordId: validationTestIds.packageRecordId,
      type: 'dlc',
      slug: 'snow',
      ownerProfileId: null,
      publisherId: null,
      createdByProfileId: profileId,
    });
    await tx.insert(workshopPackageVersionWorkflows).values({
      workItemId: validationTestIds.workItemId,
      packageRecordId: validationTestIds.packageRecordId,
      status: 'draft',
      createdByProfileId: profileId,
    });
    await tx.insert(workshopAuthoringDrafts).values({
      draftId: validationTestIds.draftId,
      workItemId: validationTestIds.workItemId,
      revision: 7,
      contentEnvelope: draftEnvelope,
      contentHash: draftHash,
      payloadBytes: draftPayloadBytes,
      baseContentHash: draftHash,
      basePayloadBytes: draftPayloadBytes,
      createdByProfileId: profileId,
      updatedByProfileId: profileId,
    });
    await tx.insert(workshopUnpublishedQuotaAllocations).values({
      packageRecordId: validationTestIds.packageRecordId,
      workItemId: validationTestIds.workItemId,
      contentOwnerProfileId: null,
      contentBytes: 0,
    });
  });
  for (const entryId of entryIds) {
    await testDatabase.database.query(`
      insert into workshop_package_entry_identities (entry_id, package_record_id)
      values ($1, $2)
    `, [entryId.slice('entry_'.length), validationTestIds.packageRecordId]);
  }
  await testDatabase.database.query(`
    insert into workshop_validation_snapshots (
      snapshot_id, package_record_id, work_item_id, draft_id, revision,
      source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
      created_by_profile_id
    ) values ($1, $2, $3, $4, 7, $5, $6, $7::jsonb, $8, $9)
  `, [
    validationTestIds.snapshotId,
    validationTestIds.packageRecordId,
    validationTestIds.workItemId,
    validationTestIds.draftId,
    draftHash,
    encodedSnapshot.snapshotHash,
    encodedSnapshot.canonicalJson,
    encodedSnapshot.payloadBytes,
    profileId,
  ]);
  await testDatabase.execute(async (database) => {
    await database.insert(workshopValidationRuns).values({
      validationRunId: validationTestIds.validationRunId,
      snapshotId: validationTestIds.snapshotId,
      rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
      createdByProfileId: profileId,
    });
  });
}

try {
  await seedFixture();
  const persistence = createDrizzleWorkshopValidationPersistence({
    blobEnvironment: 'preview',
    readMaterializedDraft: readMaterializedAuthoringDraft,
    releaseAuthoringSnapshotDecoder: {
      decode: (persisted: unknown) => packageReleaseAuthoringSnapshotCodec.decode(persisted).data,
    },
  });
  const catalog = createStaticWorkshopValidationCatalogPort<WorkshopDatabaseTransaction>(
    createValidTrustedCatalog(),
  );

  const service = createWorkshopValidationService({
    persistence,
    catalog,
    registry: activeWorkshopValidationRuleset,
    runTransaction: (operation) => transaction(operation),
    generateId: () => claimToken,
    createEntryContentResolver: () => createTestEntryContentStore().resolver,
  });
  if (globalThis.gc) globalThis.gc();
  const settled = await service.executeValidationAttempt(
    validationTestIds.validationRunId,
    workflowRunId,
  );
  assert.equal(settled.kind, 'settled');
  assert.equal(settled.run.status, 'completed');
  assert.equal(settled.run.report?.status, 'completed');

  const [stored] = await testDatabase.database.query<{
    status: string;
    submission_content_hash: string | null;
    submission_payload_bytes: number | null;
    candidate_entries: number | null;
  }>(`
    select status, submission_content_hash, submission_payload_bytes,
      (select count(*)::int from jsonb_each(
        submission_candidate_envelope -> 'data' -> 'entries'
      )) as candidate_entries
    from workshop_validation_runs
    where validation_run_id = $1
  `, [validationTestIds.validationRunId]).then(({ rows }) => rows);
  assert(stored);
  process.stdout.write(`${JSON.stringify({
    shape,
    status: stored.status,
    gate: settled.run.report.summary.gate,
    candidateHash: stored.submission_content_hash,
    candidateBytes: stored.submission_payload_bytes,
    candidateEntries: stored.candidate_entries,
  })}\n`);
} finally {
  await testDatabase.close();
}
