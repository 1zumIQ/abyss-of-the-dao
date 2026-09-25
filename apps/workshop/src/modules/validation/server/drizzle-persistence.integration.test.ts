import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  authoringDraftCodec,
  authoringDraftDataSchemaV2,
} from '@/modules/content/domain';
import {
  createDrizzleWorkshopImagePreviewPersistence,
} from '@/modules/authoring/server/drizzle-image-preview-persistence';
import { DYMOD_MAX_CSS_FILE_BYTES } from '@/modules/dymod/domain';
import {
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  packageReleaseAuthoringSnapshotCodec,
} from '@/modules/validation/domain/published-authoring-snapshot';
import {
  submissionContentCodec,
  validationExecutionReportDataSchemaV1,
} from '@/modules/validation/domain';
import {
  workshopAuthoringDrafts,
  workshopCleanupOutbox,
  workshopDraftPrivateImageReferences,
  workshopImageUploadIntents,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopPrivateImageObjects,
  workshopProfileUsage,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissions,
  workshopUnpublishedQuotaAllocations,
  workshopValidationRuns,
} from '@/platform/database/schema';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';
import {
  expectValidationSnapshotEnvelopesAreProjected,
  inLoggedTransaction,
  type QueryLogEntry,
} from '#test/query-log';
import {
  createDrizzleWorkshopWorkflowDispatchPersistence,
} from '@/platform/workflow-dispatch';
import { asc, eq } from 'drizzle-orm';

import { activeWorkshopValidationRuleset } from './active-ruleset';
import {
  encodeValidationExecutionReport,
  encodeValidationSnapshot,
  sha256CanonicalJson,
} from './canonical';
import { createStaticWorkshopValidationCatalogPort } from '#test/validation-catalog';
import { createDrizzleWorkshopValidationPersistence } from './drizzle-persistence';
import { createWorkshopValidationRecoveryService } from './recovery';
import { createWorkshopValidationService } from './service';
import { encodeValidatedSnapshotSubmissionCandidate } from './submission-projection';
import {
  createValidTrustedCatalog,
  createValidValidationSnapshot,
  createValidValidationDraft,
  validationTestIds,
} from './test-fixtures';
import { runValidationRuleset } from './runner';
import { packageLocator } from './rules/helpers';

const profileId = '01890d57-02d8-7cc1-98a1-123456789aa0';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const claimToken = '01890d57-02d8-7cc1-98a1-123456789aa1';
const workflowRunId = 'validation:test-run';
const secondRecoveryRunId = '01890d57-02d8-7cc1-98a1-123456789ae1';
const secondRecoveryWorkflowRunId = 'validation:second-observation';
const staleClaimToken = '01890d57-02d8-7cc1-98a1-123456789aa2';
const submissionId = '01890d57-02d8-7cc1-98a1-123456789aa3';
const usedAssetId = '01890d57-02d8-7cc1-98a1-123456789aa4';
const usedObjectId = '01890d57-02d8-7cc1-98a1-123456789aa5';
const usedIntentId = '01890d57-02d8-7cc1-98a1-123456789aa6';
const usedClientRequestId = '01890d57-02d8-7cc1-98a1-123456789aa7';
const usedLeaseId = '01890d57-02d8-7cc1-98a1-123456789aa8';
const unusedAssetId = '01890d57-02d8-7cc1-98a1-123456789aa9';
const unusedObjectId = '01890d57-02d8-7cc1-98a1-123456789aba';
const unusedIntentId = '01890d57-02d8-7cc1-98a1-123456789abb';
const unusedClientRequestId = '01890d57-02d8-7cc1-98a1-123456789abc';
const unusedLeaseId = '01890d57-02d8-7cc1-98a1-123456789abd';
const quotaFillerPackageRecordId = '01890d57-02d8-7cc1-98a1-123456789ac0';
const quotaFillerWorkItemId = '01890d57-02d8-7cc1-98a1-123456789ac1';
const quotaFillerDraftId = '01890d57-02d8-7cc1-98a1-123456789ac2';
const actor: WorkshopActor = {
  profileId,
  publisherId,
  status: 'active',
  roles: [],
};
const otherActor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789abe',
  publisherId: `pub_v1_${'b'.repeat(32)}`,
  status: 'active',
  roles: [],
};

let testDatabase: WorkshopPGliteTestDatabase;
let persistence: ReturnType<typeof createDrizzleWorkshopValidationPersistence>;
type PrepareRunInput = Omit<
  Parameters<typeof persistence.prepareRun>[1],
  'admission'
>;

const releaseAuthoringSnapshotDecoder = Object.freeze({
  decode(persisted: unknown) {
    return packageReleaseAuthoringSnapshotCodec.decode(persisted).data;
  },
});

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

function catalogPort() {
  return createStaticWorkshopValidationCatalogPort<WorkshopDatabaseTransaction>(
    createValidTrustedCatalog(),
  );
}

function encodeQuotaFillerDraft(targetPayloadBytes: number) {
  const stylePaths = Array.from(
    { length: 16 },
    (_, index) => `assets/quota${index}.css`,
  );
  const baseDraft = authoringDraftDataSchemaV2.parse({
    ...createValidValidationDraft(),
    displayName: 'Quota filler',
    summary: 'Consumes the remaining unpublished-content quota in this fixture.',
    entries: {},
    ordering: {
      openingPresetOrder: [],
      worldbookOrder: [],
      regexOrder: [],
      styleOrder: stylePaths,
    },
    styles: Object.fromEntries(stylePaths.map((path) => [path, ''])),
  });
  const baseEnvelope = authoringDraftCodec.encode(baseDraft);
  const basePayloadBytes = new TextEncoder().encode(
    sha256CanonicalJson(baseEnvelope).canonicalJson,
  ).byteLength;
  let remainingBytes = targetPayloadBytes - basePayloadBytes;
  if (
    remainingBytes < 0
    || remainingBytes > stylePaths.length * DYMOD_MAX_CSS_FILE_BYTES
  ) {
    throw new RangeError('Quota filler payload is outside the valid Draft section budget');
  }
  const styles = Object.fromEntries(stylePaths.map((path) => {
    const byteLength = Math.min(remainingBytes, DYMOD_MAX_CSS_FILE_BYTES);
    remainingBytes -= byteLength;
    return [path, 'x'.repeat(byteLength)];
  }));
  const draft = authoringDraftDataSchemaV2.parse({ ...baseDraft, styles });
  const envelope = authoringDraftCodec.encode(draft);
  const encoded = sha256CanonicalJson(envelope);
  const payloadBytes = new TextEncoder().encode(encoded.canonicalJson).byteLength;
  if (payloadBytes !== targetPayloadBytes) {
    throw new Error('Quota filler Draft did not reach its exact canonical payload size');
  }
  return Object.freeze({ envelope, contentHash: encoded.sha256, payloadBytes });
}

async function admitAndPrepareRun(
  transaction: WorkshopDatabaseTransaction,
  record: PrepareRunInput,
  runtimePersistence = persistence,
) {
  const identity = {
    actor: record.actor,
    draftId: record.draftId,
    expectedRevision: record.expectedRevision,
    rulesetVersion: record.registry.rulesetVersion,
  } as const;
  let admission = await runtimePersistence.admitRunPreparation(
    transaction,
    identity,
  );
  if (admission.ok && admission.value.kind === 'catalog_required') {
    admission = await runtimePersistence.admitRunPreparation(transaction, {
      ...identity,
      catalogHash: record.catalog.catalogHash,
    });
  }
  if (!admission.ok) return admission;
  if (admission.value.kind === 'reused') {
    return { ok: true as const, value: admission.value.prepared };
  }
  if (admission.value.kind !== 'admitted') {
    throw new Error('Expected stable validation admission decision');
  }
  return runtimePersistence.prepareRun(transaction, {
    ...record,
    admission: admission.value,
  });
}

async function admitOwnerPreparation(
  transaction: WorkshopDatabaseTransaction,
  expectedRevision = 7,
) {
  const catalog = await catalogPort().readCurrent(transaction);
  return persistence.admitRunPreparation(transaction, {
    actor,
    draftId: validationTestIds.draftId,
    expectedRevision,
    catalogHash: catalog.catalogHash,
    rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
  });
}

async function prepareOwnerRun(
  expectedRevision = 7,
  runtimePersistence = persistence,
) {
  const catalog = catalogPort();
  return inTransaction(async (transaction) => admitAndPrepareRun(transaction, {
    actor,
    draftId: validationTestIds.draftId,
    expectedRevision,
    snapshotId: validationTestIds.snapshotId,
    validationRunId: validationTestIds.validationRunId,
    catalog: await catalog.readCurrent(transaction),
    registry: activeWorkshopValidationRuleset,
  }, runtimePersistence));
}

async function claimOwnerRun(token = claimToken) {
  return inTransaction((transaction) => persistence.claimRun(
    transaction,
    validationTestIds.validationRunId,
    workflowRunId,
    token,
  ));
}

async function expireRunClaimAndDeadline(
  validationRunId: string,
  executionAttemptCount = 1,
): Promise<void> {
  await testDatabase.database.exec(`
    alter table workshop_validation_runs disable trigger user;
  `);
  try {
    await testDatabase.database.query(`
      update workshop_validation_runs
      set created_at = statement_timestamp() - interval '20 minutes',
          started_at = statement_timestamp() - interval '19 minutes',
          deadline_at = statement_timestamp() - interval '17 minutes',
          claim_acquired_at = statement_timestamp() - interval '10 minutes',
          claim_expires_at = statement_timestamp() - interval '9 minutes 15 seconds',
          claim_generation = $2,
          attempt_count = $2
      where validation_run_id = $1
    `, [validationRunId, executionAttemptCount]);
  } finally {
    await testDatabase.database.exec(`
      alter table workshop_validation_runs enable trigger user;
    `);
  }
}

async function elapseRecoveryCooldown(
  validationRunId = validationTestIds.validationRunId,
): Promise<void> {
  await testDatabase.database.exec(`
    alter table workshop_validation_runs disable trigger user;
  `);
  try {
    await testDatabase.database.query(`
      update workshop_validation_runs
      set recovery_observed_at = date_trunc(
        'milliseconds', statement_timestamp() - interval '6 minutes'
      )
      where validation_run_id = $1
    `, [validationRunId]);
  } finally {
    await testDatabase.database.exec(`
      alter table workshop_validation_runs enable trigger user;
    `);
  }
}

function validationRecoveryService() {
  const executionService = createWorkshopValidationService({
    persistence,
    catalog: catalogPort(),
    registry: activeWorkshopValidationRuleset,
    runTransaction: inTransaction,
    generateId: () => staleClaimToken,
  });
  return createWorkshopValidationRecoveryService({
    runDatabaseOperation: testDatabase.execute,
    settleExhaustedRecoveryClaim: executionService.settleExhaustedRecoveryClaim,
  });
}

async function ageValidationDispatchAcknowledgement(): Promise<void> {
  await testDatabase.database.exec(`
    alter table workshop_validation_runs disable trigger user;
  `);
  try {
    await testDatabase.database.query(`
      update workshop_validation_runs
      set dispatch_acknowledged_at = statement_timestamp() - interval '31 seconds'
      where validation_run_id = $1
    `, [validationTestIds.validationRunId]);
  } finally {
    await testDatabase.database.exec(`
      alter table workshop_validation_runs enable trigger user;
    `);
  }
}

async function setAcceptedCountForTest(acceptedCount: number): Promise<void> {
  await testDatabase.database.exec(`
    alter table workshop_validation_admission_windows disable trigger user;
  `);
  try {
    await testDatabase.database.query(`
      update workshop_validation_admission_windows
      set accepted_count = $1
      where profile_id = $2
    `, [acceptedCount, profileId]);
  } finally {
    await testDatabase.database.exec(`
      alter table workshop_validation_admission_windows enable trigger user;
    `);
  }
}

async function installActivePrivateAsset(input: Readonly<{
  assetId: string;
  privateObjectId: string;
  uploadIntentId: string;
  clientRequestId: string;
  leaseId: string;
  sha256: string;
}>): Promise<void> {
  const blobId = `sha256:${input.sha256}`;
  await testDatabase.database.exec(`
    begin;
    update workshop_profile_usage
    set private_blob_reserved_bytes = private_blob_reserved_bytes + 8392704
    where profile_id = '${profileId}';
    insert into workshop_image_upload_intents (
      upload_intent_id, client_request_id, owner_profile_id, package_record_id,
      draft_id, environment, state, declared_byte_length, declared_media_type,
      reserved_bytes, private_object_id, upload_deadline_at
    ) values (
      '${input.uploadIntentId}', '${input.clientRequestId}', '${profileId}',
      '${validationTestIds.packageRecordId}', '${validationTestIds.draftId}',
      'preview', 'reserved', 4096, 'image/png', 8392704,
      '${input.privateObjectId}', statement_timestamp() + interval '3 minutes'
    );
    update workshop_image_upload_intents
    set state = 'processing', reserved_bytes = 8388608,
        lease_id = '${input.leaseId}', lease_acquired_at = statement_timestamp(),
        attempt_count = 1, updated_at = statement_timestamp()
    where upload_intent_id = '${input.uploadIntentId}';
    update workshop_profile_usage
    set private_blob_reserved_bytes = private_blob_reserved_bytes - 4096
    where profile_id = '${profileId}';
    insert into workshop_private_image_objects (
      private_object_id, source_upload_intent_id, owner_profile_id,
      package_record_id, environment, pathname, blob_id, sha256, mime_type,
      normalizer_version, width, height, byte_length, blur_data_url
    ) values (
      '${input.privateObjectId}', '${input.uploadIntentId}', '${profileId}',
      '${validationTestIds.packageRecordId}', 'preview',
      'packages/${validationTestIds.packageRecordId}/drafts/${validationTestIds.draftId}/assets/${input.privateObjectId}/${input.sha256}.webp',
      '${blobId}', '${input.sha256}', 'image/webp', 'static-lossless-webp-v3',
      64, 64, 4096, 'data:image/webp;base64,AAAA'
    );
    update workshop_profile_usage
    set private_blob_reserved_bytes = private_blob_reserved_bytes - 8388608,
        unpublished_private_blob_bytes = unpublished_private_blob_bytes + 4096
    where profile_id = '${profileId}';
    update workshop_image_upload_intents
    set reserved_bytes = 0, quota_released_at = statement_timestamp(),
        updated_at = statement_timestamp()
    where upload_intent_id = '${input.uploadIntentId}';
    update workshop_private_image_objects
    set state = 'active', blob_url = 'https://private.example/${input.privateObjectId}',
        etag = 'etag-${input.assetId}', unreferenced_at = statement_timestamp(),
        updated_at = statement_timestamp()
    where private_object_id = '${input.privateObjectId}';
    update workshop_image_upload_intents
    set state = 'ready', lease_id = null, lease_acquired_at = null,
        ready_at = statement_timestamp(),
        updated_at = statement_timestamp()
    where upload_intent_id = '${input.uploadIntentId}';
    commit;
    insert into workshop_package_asset_identities (asset_id, package_record_id)
    values ('${input.assetId}', '${validationTestIds.packageRecordId}');
  `);
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  persistence = createDrizzleWorkshopValidationPersistence({
    blobEnvironment: 'preview',
    releaseAuthoringSnapshotDecoder,
  });
  const draftEnvelope = authoringDraftCodec.encode(createValidValidationDraft());
  const encodedDraft = sha256CanonicalJson(draftEnvelope);
  const payloadBytes = new TextEncoder().encode(encodedDraft.canonicalJson).byteLength;
  await testDatabase.database.exec(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values (
      '${profileId}', 'dsk_v1_${'b'.repeat(64)}', '${publisherId}', 'snow', 'Snow'
    );
    insert into workshop_profile_usage (profile_id)
    values ('${profileId}');
  `);
  await inTransaction(async (transaction) => {
    await transaction.insert(workshopPackages).values({
      packageRecordId: validationTestIds.packageRecordId,
      type: 'mod',
      slug: 'snow',
      ownerProfileId: profileId,
      publisherId,
      createdByProfileId: profileId,
    });
    await transaction.insert(workshopPackageVersionWorkflows).values({
      workItemId: validationTestIds.workItemId,
      packageRecordId: validationTestIds.packageRecordId,
      status: 'draft',
      createdByProfileId: profileId,
    });
    await transaction.insert(workshopAuthoringDrafts).values({
      draftId: validationTestIds.draftId,
      workItemId: validationTestIds.workItemId,
      revision: 7,
      contentEnvelope: draftEnvelope,
      contentHash: encodedDraft.sha256,
      payloadBytes,
      baseContentHash: encodedDraft.sha256,
      basePayloadBytes: payloadBytes,
      createdByProfileId: profileId,
      updatedByProfileId: profileId,
    });
    await transaction.insert(workshopUnpublishedQuotaAllocations).values({
      packageRecordId: validationTestIds.packageRecordId,
      workItemId: validationTestIds.workItemId,
      contentOwnerProfileId: profileId,
      contentBytes: payloadBytes,
    });
  });
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Drizzle Workshop validation persistence', () => {
  it('leaves terminal report semantics to the verified application codec', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const snapshot = createValidValidationSnapshot();
    const { snapshotHash } = encodeValidationSnapshot(snapshot);
    const dispatch = createDrizzleWorkshopWorkflowDispatchPersistence();
    const claim = await inTransaction((transaction) => dispatch.claimValidation(
      transaction,
      validationTestIds.validationRunId,
    ));
    if (claim === null) throw new Error('Expected a validation dispatch claim');

    const reportWithoutFailureCode = {
      schemaVersion: 1,
      data: {
        validationRunId: validationTestIds.validationRunId,
        snapshotId: validationTestIds.snapshotId,
        draftId: snapshot.draftId,
        revision: snapshot.revision,
        sourceDraftHash: snapshot.sourceDraftHash,
        snapshotHash,
        catalogHash: snapshot.catalogHash,
        rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
        status: 'failed',
        failure: {
          message: 'Validation Workflow could not start',
          retryable: true,
        },
      },
    };
    const reportHash = sha256CanonicalJson(reportWithoutFailureCode).sha256;
    await expect(testDatabase.database.query(`
      update workshop_validation_runs
      set status = 'failed',
        dispatch_lease_token = null,
        dispatch_lease_expires_at = null,
        dispatch_updated_at = statement_timestamp(),
        report_envelope = $1::jsonb,
        report_hash = $2,
        completed_at = statement_timestamp(),
        updated_at = statement_timestamp()
      where validation_run_id = $3
    `, [
      JSON.stringify(reportWithoutFailureCode),
      reportHash,
      validationTestIds.validationRunId,
    ])).resolves.toBeDefined();

    await expect(inTransaction((transaction) => persistence.readRun(transaction, {
      actor,
      validationRunId: validationTestIds.validationRunId,
    }))).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_INFRASTRUCTURE_FAILED',
    });
  });

  it('truthfully fails a queued run when its claimed Workflow start fails', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const snapshot = createValidValidationSnapshot();
    const { snapshotHash } = encodeValidationSnapshot(snapshot);
    const dispatch = createDrizzleWorkshopWorkflowDispatchPersistence();
    const claim = await inTransaction((transaction) => dispatch.claimValidation(
      transaction,
      validationTestIds.validationRunId,
    ));
    if (claim === null) throw new Error('Expected a validation dispatch claim');

    await expect(inTransaction((transaction) => dispatch.failValidation(
      transaction,
      claim,
      {
        code: 'provider_temporarily_unavailable',
        classification: 'transient_provider',
        retryable: true,
      },
    ))).resolves.toBe(true);

    await expect(inTransaction((transaction) => persistence.readRun(transaction, {
      actor,
      validationRunId: validationTestIds.validationRunId,
    }))).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'failed',
        startedAt: null,
        completedAt: expect.any(Date),
        report: {
          validationRunId: validationTestIds.validationRunId,
          snapshotId: validationTestIds.snapshotId,
          draftId: validationTestIds.draftId,
          revision: 7,
          sourceDraftHash: snapshot.sourceDraftHash,
          snapshotHash,
          catalogHash: snapshot.catalogHash,
          rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
          status: 'failed',
          failure: {
            code: 'workflow_start_failed',
            message: 'Validation Workflow could not start',
            retryable: true,
          },
        },
      },
    });
    await expect(testDatabase.database.query<{ active_count: number }>(`
      select count(*)::int as active_count
      from workshop_validation_runs
      where created_by_profile_id = $1
        and status in ('queued', 'running')
    `, [profileId])).resolves.toMatchObject({ rows: [{ active_count: 0 }] });
  });

  it('rejects a Workflow start failure after execution has begun', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const claimed = await claimOwnerRun();
    if (!claimed.ok || claimed.value.kind !== 'claimed') {
      throw new Error('Expected claimed validation run');
    }
    const activeClaim = claimed.value.value;
    const report = validationExecutionReportDataSchemaV1.parse({
      validationRunId: activeClaim.claim.validationRunId,
      snapshotId: activeClaim.snapshotId,
      draftId: activeClaim.snapshot.draftId,
      revision: activeClaim.snapshot.revision,
      sourceDraftHash: activeClaim.snapshot.sourceDraftHash,
      snapshotHash: activeClaim.snapshotHash,
      catalogHash: activeClaim.snapshot.catalogHash,
      rulesetVersion: activeClaim.rulesetVersion,
      status: 'failed',
      failure: {
        code: 'workflow_start_failed',
        message: 'Validation Workflow could not start',
        retryable: true,
      },
    });

    await expect(inTransaction((transaction) => persistence.finalizeRun(
      transaction,
      {
        claim: activeClaim.claim,
        report,
        submissionCandidate: null,
      },
    ))).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_INFRASTRUCTURE_FAILED',
    });
    await expect(inTransaction((transaction) => persistence.readRun(transaction, {
      actor,
      validationRunId: validationTestIds.validationRunId,
    }))).resolves.toMatchObject({
      ok: true,
      value: { status: 'running', startedAt: expect.any(Date) },
    });
  });

  it('fails closed when a start-failure report has an execution start time', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const dispatch = createDrizzleWorkshopWorkflowDispatchPersistence();
    const claim = await inTransaction((transaction) => dispatch.claimValidation(
      transaction,
      validationTestIds.validationRunId,
    ));
    if (claim === null) throw new Error('Expected a validation dispatch claim');
    await expect(inTransaction((transaction) => dispatch.failValidation(
      transaction,
      claim,
      {
        code: 'provider_temporarily_unavailable',
        classification: 'transient_provider',
        retryable: true,
      },
    ))).resolves.toBe(true);

    await testDatabase.database.exec(`
      alter table workshop_validation_runs disable trigger user;
    `);
    try {
      await testDatabase.database.query(`
        update workshop_validation_runs
        set started_at = created_at
        where validation_run_id = $1
      `, [validationTestIds.validationRunId]);
    } finally {
      await testDatabase.database.exec(`
        alter table workshop_validation_runs enable trigger user;
      `);
    }

    await expect(inTransaction((transaction) => persistence.readRun(transaction, {
      actor,
      validationRunId: validationTestIds.validationRunId,
    }))).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_INFRASTRUCTURE_FAILED',
    });
  });

  it('does not overwrite a Workflow first-step winner with a start failure', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const dispatch = createDrizzleWorkshopWorkflowDispatchPersistence();
    const dispatchClaim = await inTransaction(
      (transaction) => dispatch.claimValidation(
        transaction,
        validationTestIds.validationRunId,
      ),
    );
    if (dispatchClaim === null) throw new Error('Expected a validation dispatch claim');

    await expect(claimOwnerRun()).resolves.toMatchObject({
      ok: true,
      value: { kind: 'claimed' },
    });
    await expect(inTransaction((transaction) => dispatch.failValidation(
      transaction,
      dispatchClaim,
      {
        code: 'provider_temporarily_unavailable',
        classification: 'transient_provider',
        retryable: true,
      },
    ))).resolves.toBe(false);

    await expect(inTransaction((transaction) => persistence.readRun(transaction, {
      actor,
      validationRunId: validationTestIds.validationRunId,
    }))).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'running',
        startedAt: expect.any(Date),
        report: null,
      },
    });
  });

  it('re-drives an acknowledged queued run after the handoff fence expires', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const dispatch = createDrizzleWorkshopWorkflowDispatchPersistence();
    const initial = await inTransaction((transaction) => (
      dispatch.claimValidation(transaction, validationTestIds.validationRunId)
    ));
    if (initial === null) throw new Error('Expected the initial dispatch claim');
    expect(initial).toMatchObject({
      expectedWorkflowRunId: null,
      work: {
        kind: 'validation',
        validationRunId: validationTestIds.validationRunId,
        dispatchId: initial.leaseToken,
      },
    });
    await expect(inTransaction((transaction) => dispatch.acknowledge(
      transaction,
      initial,
      'validation-provider-a',
    ))).resolves.toEqual({ status: 'acknowledged' });
    await expect(inTransaction((transaction) => (
      dispatch.claimValidation(transaction, validationTestIds.validationRunId)
    ))).resolves.toBeNull();

    await ageValidationDispatchAcknowledgement();
    const firstRedrive = await inTransaction((transaction) => (
      dispatch.claimValidation(transaction, validationTestIds.validationRunId)
    ));
    if (firstRedrive === null) throw new Error('Expected a stale ACK redrive');
    expect(firstRedrive).toMatchObject({
      expectedWorkflowRunId: 'validation-provider-a',
      work: {
        kind: 'validation',
        dispatchId: firstRedrive.leaseToken,
      },
    });
    expect(firstRedrive.leaseToken).not.toBe(initial.leaseToken);

    await expect(inTransaction((transaction) => dispatch.failValidation(
      transaction,
      firstRedrive,
      {
        code: 'provider_temporarily_unavailable',
        classification: 'transient_provider',
        retryable: true,
      },
    ))).resolves.toBe(true);
    await expect(testDatabase.database.query<{
      status: string;
      workflow_run_id: string | null;
      dispatch_lease_token: string | null;
    }>(`
      select status, workflow_run_id, dispatch_lease_token
      from workshop_validation_runs
      where validation_run_id = $1
    `, [validationTestIds.validationRunId])).resolves.toMatchObject({
      rows: [{
        status: 'queued',
        workflow_run_id: 'validation-provider-a',
        dispatch_lease_token: null,
      }],
    });

    const replacement = await inTransaction((transaction) => (
      dispatch.claimValidation(transaction, validationTestIds.validationRunId)
    ));
    if (replacement === null) throw new Error('Expected the replacement dispatch');
    await expect(inTransaction((transaction) => dispatch.acknowledge(
      transaction,
      replacement,
      'validation-provider-b',
    ))).resolves.toEqual({ status: 'acknowledged' });

    await expect(inTransaction((transaction) => persistence.claimRun(
      transaction,
      validationTestIds.validationRunId,
      'validation-provider-a',
      staleClaimToken,
    ))).resolves.toMatchObject({ ok: true, value: { kind: 'busy' } });
    await expect(inTransaction((transaction) => persistence.claimRun(
      transaction,
      validationTestIds.validationRunId,
      'validation-provider-b',
      claimToken,
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        kind: 'claimed',
        value: { claim: { workflowRunId: 'validation-provider-b' } },
      },
    });
    await expect(inTransaction((transaction) => persistence.claimRun(
      transaction,
      validationTestIds.validationRunId,
      'validation-provider-a',
      staleClaimToken,
    ))).resolves.toMatchObject({ ok: true, value: { kind: 'busy' } });
  });

  it('lets an acknowledged Workflow first step win a concurrent redrive', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const dispatch = createDrizzleWorkshopWorkflowDispatchPersistence();
    const initial = await inTransaction((transaction) => (
      dispatch.claimValidation(transaction, validationTestIds.validationRunId)
    ));
    if (initial === null) throw new Error('Expected the initial dispatch claim');
    await expect(inTransaction((transaction) => dispatch.acknowledge(
      transaction,
      initial,
      'validation-provider-a',
    ))).resolves.toEqual({ status: 'acknowledged' });
    await ageValidationDispatchAcknowledgement();
    const redrive = await inTransaction((transaction) => (
      dispatch.claimValidation(transaction, validationTestIds.validationRunId)
    ));
    if (redrive === null) throw new Error('Expected a stale ACK redrive');

    await expect(inTransaction((transaction) => persistence.claimRun(
      transaction,
      validationTestIds.validationRunId,
      'validation-provider-a',
      claimToken,
    ))).resolves.toMatchObject({ ok: true, value: { kind: 'claimed' } });
    await expect(inTransaction((transaction) => dispatch.acknowledge(
      transaction,
      redrive,
      'validation-provider-b',
    ))).resolves.toEqual({ status: 'lost' });
    await expect(testDatabase.database.query<{
      status: string;
      workflow_run_id: string;
    }>(`
      select status, workflow_run_id
      from workshop_validation_runs
      where validation_run_id = $1
    `, [validationTestIds.validationRunId])).resolves.toMatchObject({
      rows: [{
        status: 'running',
        workflow_run_id: 'validation-provider-a',
      }],
    });
  });

  it('terminalizes an acknowledged run when its redrive reaches the aggregate deadline', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const dispatch = createDrizzleWorkshopWorkflowDispatchPersistence();
    const initial = await inTransaction((transaction) => (
      dispatch.claimValidation(transaction, validationTestIds.validationRunId)
    ));
    if (initial === null) throw new Error('Expected the initial dispatch claim');
    await expect(inTransaction((transaction) => dispatch.acknowledge(
      transaction,
      initial,
      'validation-provider-stalled',
    ))).resolves.toEqual({ status: 'acknowledged' });

    await testDatabase.database.exec(`
      alter table workshop_validation_runs disable trigger user;
    `);
    try {
      await testDatabase.database.query(`
        update workshop_validation_runs
        set created_at = statement_timestamp() - interval '181 seconds',
          deadline_at = statement_timestamp() - interval '1 second'
        where validation_run_id = $1
      `, [validationTestIds.validationRunId]);
    } finally {
      await testDatabase.database.exec(`
        alter table workshop_validation_runs enable trigger user;
      `);
    }

    const redrive = await inTransaction((transaction) => (
      dispatch.claimValidation(transaction, validationTestIds.validationRunId)
    ));
    if (redrive === null) throw new Error('Expected the deadline redrive claim');
    await expect(inTransaction((transaction) => dispatch.failValidation(
      transaction,
      redrive,
      {
        code: 'provider_temporarily_unavailable',
        classification: 'transient_provider',
        retryable: true,
      },
    ))).resolves.toBe(true);
    await expect(inTransaction((transaction) => persistence.readRun(transaction, {
      actor,
      validationRunId: validationTestIds.validationRunId,
    }))).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'failed',
        startedAt: null,
        report: {
          status: 'failed',
          failure: {
            code: 'workflow_start_failed',
            retryable: true,
          },
        },
      },
    });
    await expect(testDatabase.database.query<{
      workflow_run_id: string | null;
      dispatch_acknowledged_at: Date | null;
    }>(`
      select workflow_run_id, dispatch_acknowledged_at
      from workshop_validation_runs
      where validation_run_id = $1
    `, [validationTestIds.validationRunId])).resolves.toMatchObject({
      rows: [{
        workflow_run_id: null,
        dispatch_acknowledged_at: null,
      }],
    });
  });

  it('claims one bounded restart at a time and settles an exhausted overdue run once', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    await expect(claimOwnerRun()).resolves.toMatchObject({
      ok: true,
      value: { kind: 'claimed' },
    });
    const recovery = validationRecoveryService();
    await expect(recovery.listExpiredValidationWorkflowRuns()).resolves.toEqual([]);
    await expireRunClaimAndDeadline(validationTestIds.validationRunId, 3);

    for (let expectedAttempt = 1; expectedAttempt <= 3; expectedAttempt += 1) {
      const [candidate] = await recovery.listExpiredValidationWorkflowRuns();
      if (!candidate) throw new Error('Expected an expired validation run');
      const [first, concurrent] = await Promise.all([
        recovery.claimExpiredValidationWorkflowRun(candidate),
        recovery.claimExpiredValidationWorkflowRun(candidate),
      ]);
      expect([first.kind, concurrent.kind].sort()).toEqual(['lost', 'restart']);
      const restart = first.kind === 'restart' ? first : concurrent;
      if (restart.kind !== 'restart') throw new Error('Expected one restart claim');
      expect(restart.recoveryAttemptCount).toBe(expectedAttempt);
      await expect(recovery.listExpiredValidationWorkflowRuns()).resolves.toEqual([]);
      await elapseRecoveryCooldown();
    }

    const [exhaustedCandidate] = await recovery.listExpiredValidationWorkflowRuns();
    if (!exhaustedCandidate) throw new Error('Expected an exhausted validation run');
    const exhausted = await recovery.claimExpiredValidationWorkflowRun(
      exhaustedCandidate,
    );
    expect(exhausted.kind).toBe('settle_exhausted');
    if (exhausted.kind !== 'settle_exhausted') {
      throw new Error('Expected the exhausted recovery claim');
    }
    const settled = await recovery.settleExhaustedValidationWorkflowRun(exhausted);
    expect(settled).toMatchObject({
      kind: 'settled',
      run: {
        status: 'failed',
        report: {
          failure: {
            code: 'rule_execution_timed_out',
            retryable: false,
          },
        },
      },
    });
    const [persisted] = await testDatabase.database.query<{
      status: string;
      report_hash: string;
      recovery_attempt_count: number;
    }>(`
      select status, report_hash, recovery_attempt_count
      from workshop_validation_runs
      where validation_run_id = $1
    `, [validationTestIds.validationRunId]).then((result) => result.rows);
    expect(persisted).toMatchObject({
      status: 'failed',
      recovery_attempt_count: 3,
    });
    expect(persisted?.report_hash).toMatch(/^[0-9a-f]{64}$/);
    await expect(claimOwnerRun(staleClaimToken)).resolves.toMatchObject({
      ok: true,
      value: {
        kind: 'settled',
        run: {
          status: 'failed',
          reportHash: persisted?.report_hash,
        },
      },
    });
    await expect(recovery.settleExhaustedValidationWorkflowRun(exhausted))
      .resolves.toEqual({ kind: 'lost' });
    const [replayed] = await testDatabase.database.query<{ report_hash: string }>(`
      select report_hash from workshop_validation_runs where validation_run_id = $1
    `, [validationTestIds.validationRunId]).then((result) => result.rows);
    expect(replayed?.report_hash).toBe(persisted?.report_hash);
  });

  it('rotates a bounded recovery scan past repeatedly observed active runs', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    await expect(claimOwnerRun()).resolves.toMatchObject({
      ok: true,
      value: { kind: 'claimed' },
    });
    await inTransaction(async (transaction) => {
      await transaction.insert(workshopValidationRuns).values({
        validationRunId: secondRecoveryRunId,
        snapshotId: validationTestIds.snapshotId,
        rulesetVersion: 'recovery-observation-v1',
        createdByProfileId: profileId,
      });
      await expect(persistence.claimRun(
        transaction,
        secondRecoveryRunId,
        secondRecoveryWorkflowRunId,
        staleClaimToken,
      )).resolves.toMatchObject({
        ok: true,
        value: { kind: 'claimed' },
      });
    });
    await expireRunClaimAndDeadline(validationTestIds.validationRunId);
    await expireRunClaimAndDeadline(secondRecoveryRunId);
    const recovery = validationRecoveryService();
    const [oldest] = await recovery.listExpiredValidationWorkflowRuns(1);
    expect(oldest?.validationRunId).toBe(validationTestIds.validationRunId);
    if (!oldest) throw new Error('Expected the oldest expired validation run');

    const observations = await Promise.all([
      recovery.observeExpiredValidationWorkflowRun(oldest),
      recovery.observeExpiredValidationWorkflowRun(oldest),
    ]);
    expect(observations.sort()).toEqual(['lost', 'observed']);
    await expect(recovery.claimExpiredValidationWorkflowRun(oldest))
      .resolves.toEqual({ kind: 'lost' });
    await expect(testDatabase.database.query<{
      recovery_attempt_count: number;
      recovery_observed_at: Date | null;
    }>(`
      select recovery_attempt_count, recovery_observed_at
      from workshop_validation_runs where validation_run_id = $1
    `, [validationTestIds.validationRunId])).resolves.toMatchObject({
      rows: [{ recovery_attempt_count: 0, recovery_observed_at: expect.any(Date) }],
    });

    // Simulate the next scheduled tick, after the short cooldown elapsed.
    await elapseRecoveryCooldown();
    const [next] = await recovery.listExpiredValidationWorkflowRuns(1);
    expect(next?.validationRunId).toBe(secondRecoveryRunId);
    if (!next) throw new Error('Expected the unobserved validation run');
    await expect(recovery.observeExpiredValidationWorkflowRun(next))
      .resolves.toBe('observed');
    const [afterSecondObservation] = await recovery.listExpiredValidationWorkflowRuns(1);
    expect(afterSecondObservation?.validationRunId).toBe(
      validationTestIds.validationRunId,
    );
  });

  it('refuses exhausted recovery settlement after the workflow claim generation changes', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    await expect(claimOwnerRun()).resolves.toMatchObject({
      ok: true,
      value: { kind: 'claimed' },
    });
    await expireRunClaimAndDeadline(validationTestIds.validationRunId);
    const recovery = validationRecoveryService();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const [candidate] = await recovery.listExpiredValidationWorkflowRuns();
      if (!candidate) throw new Error('Expected a recoverable validation run');
      await expect(recovery.claimExpiredValidationWorkflowRun(candidate))
        .resolves.toMatchObject({ kind: 'restart' });
      await elapseRecoveryCooldown();
    }
    const [candidate] = await recovery.listExpiredValidationWorkflowRuns();
    if (!candidate) throw new Error('Expected an exhausted validation run');
    const exhausted = await recovery.claimExpiredValidationWorkflowRun(candidate);
    if (exhausted.kind !== 'settle_exhausted') {
      throw new Error('Expected the exhausted recovery claim');
    }

    await expect(claimOwnerRun(staleClaimToken)).resolves.toMatchObject({
      ok: true,
      value: {
        kind: 'claimed',
        value: { claim: { claimGeneration: 2 } },
      },
    });
    await expect(recovery.settleExhaustedValidationWorkflowRun(exhausted))
      .resolves.toEqual({ kind: 'lost' });
    await expect(testDatabase.database.query<{ status: string }>(`
      select status from workshop_validation_runs where validation_run_id = $1
    `, [validationTestIds.validationRunId])).resolves.toMatchObject({
      rows: [{ status: 'running' }],
    });
  });

  it('consumes rate admission only when a new run is created', async () => {
    await expect(inTransaction((transaction) => (
      admitOwnerPreparation(transaction)
    ))).resolves.toMatchObject({
      ok: true,
      value: { kind: 'admitted' },
    });
    await expect(testDatabase.database.query<{
      accepted_count: number;
    }>(`
      select accepted_count
      from workshop_validation_admission_windows
      where profile_id = $1
    `, [profileId])).resolves.toMatchObject({
      rows: [{ accepted_count: 0 }],
    });

    await expect(prepareOwnerRun()).resolves.toMatchObject({
      ok: true,
      value: { created: true },
    });
    await expect(testDatabase.database.query<{
      accepted_count: number;
    }>(`
      select accepted_count
      from workshop_validation_admission_windows
      where profile_id = $1
    `, [profileId])).resolves.toMatchObject({
      rows: [{ accepted_count: 1 }],
    });

    await setAcceptedCountForTest(12);
    await expect(inTransaction((transaction) => (
      admitOwnerPreparation(transaction, 8)
    ))).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_RATE_LIMITED',
      retryAfterSeconds: 60,
    });
  });

  it('cleans one fixed retention batch for a large history and then retries', async () => {
    const encoded = encodeValidationSnapshot(createValidValidationSnapshot());
    await testDatabase.database.exec(`
      alter table workshop_validation_snapshots
        disable trigger workshop_validation_snapshots_quota_insert;
      alter table workshop_validation_snapshots
        disable trigger workshop_validation_snapshots_insert_guard;
    `);
    try {
      for (let index = 0; index < 100; index += 1) {
        await testDatabase.database.query(`
          insert into workshop_validation_snapshots (
            snapshot_id, package_record_id, work_item_id, draft_id, revision,
            source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
            created_by_profile_id, created_at
          ) values (
            $1, $2, $3, $4, 7, $5, $6, $7::jsonb, 1, $8,
            statement_timestamp() - interval '8 days'
          )
        `, [
          `01890d57-02d8-7cc1-98a1-${(0x3000 + index)
            .toString(16)
            .padStart(12, '0')}`,
          validationTestIds.packageRecordId,
          validationTestIds.workItemId,
          validationTestIds.draftId,
          encoded.envelope.data.sourceDraftHash,
          index.toString(16).padStart(64, '0'),
          JSON.stringify(encoded.envelope),
          profileId,
        ]);
      }
    } finally {
      await testDatabase.database.exec(`
        alter table workshop_validation_snapshots
          enable trigger workshop_validation_snapshots_quota_insert;
        alter table workshop_validation_snapshots
          enable trigger workshop_validation_snapshots_insert_guard;
      `);
    }

    await expect(inTransaction((transaction) => (
      admitOwnerPreparation(transaction)
    ))).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED',
    });
    const retained = await testDatabase.database.query<{
      accepted_count: number;
      snapshots: number;
    }>(`
      select admission.accepted_count,
        (select count(*)::int from workshop_validation_snapshots) as snapshots
      from workshop_validation_admission_windows as admission
      where admission.profile_id = $1
    `, [profileId]);
    expect(retained.rows).toEqual([{
      accepted_count: 0,
      snapshots: 84,
    }]);
  });

  it('reads run lineage and reusable candidates without the snapshot envelope', async () => {
    await prepareOwnerRun();

    // The run read model backs the run-status endpoint the editor polls while a
    // run is queued or running, so it must not transfer the sealed snapshot.
    const runQueries: QueryLogEntry[] = [];
    const run = await inLoggedTransaction(
      testDatabase.database,
      runQueries,
      (transaction) => persistence.readRun(transaction, {
        actor,
        validationRunId: validationTestIds.validationRunId,
      }),
    );
    expect(run).toMatchObject({
      ok: true,
      value: { validationRunId: validationTestIds.validationRunId, revision: 7 },
    });
    expectValidationSnapshotEnvelopesAreProjected(runQueries);

    // Reuse scans up to the retained-snapshot limit before it answers, so its
    // catalog comparison must read one scalar per candidate, not one envelope.
    const reuseQueries: QueryLogEntry[] = [];
    await inLoggedTransaction(
      testDatabase.database,
      reuseQueries,
      (transaction) => admitOwnerPreparation(transaction),
    );
    expectValidationSnapshotEnvelopesAreProjected(reuseQueries);
  });

  it('reuses the exact run before full rate, active, and retention gates', async () => {
    const first = await prepareOwnerRun();
    const seededSnapshots = Array.from({ length: 31 }, (_, index) => ({
      snapshotId: `01890d57-02d8-7cc1-98a1-${(0x4000 + index)
        .toString(16)
        .padStart(12, '0')}`,
      snapshotHash: index.toString(16).padStart(64, '0'),
      revision: 8 + index,
    }));
    const encoded = encodeValidationSnapshot(createValidValidationSnapshot());
    await testDatabase.database.exec(`
      alter table workshop_validation_snapshots disable trigger user;
    `);
    try {
      for (const seeded of seededSnapshots) {
        await testDatabase.database.query(`
          insert into workshop_validation_snapshots (
            snapshot_id, package_record_id, work_item_id, draft_id, revision,
            source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
            created_by_profile_id
          ) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 1, $9)
        `, [
          seeded.snapshotId,
          validationTestIds.packageRecordId,
          validationTestIds.workItemId,
          validationTestIds.draftId,
          seeded.revision,
          encoded.envelope.data.sourceDraftHash,
          seeded.snapshotHash,
          JSON.stringify(encoded.envelope),
          profileId,
        ]);
      }
    } finally {
      await testDatabase.database.exec(`
        alter table workshop_validation_snapshots enable trigger user;
      `);
    }
    const activeSnapshot = seededSnapshots[0];
    await testDatabase.database.exec(`
      alter table workshop_validation_runs disable trigger user;
    `);
    try {
      await testDatabase.database.query(`
        insert into workshop_validation_runs (
          validation_run_id, snapshot_id, ruleset_version, created_by_profile_id
        ) values ($1, $2, $3, $4)
      `, [
        '01890d57-02d8-7cc1-98a1-123456789b20',
        activeSnapshot.snapshotId,
        activeWorkshopValidationRuleset.rulesetVersion,
        profileId,
      ]);
    } finally {
      await testDatabase.database.exec(`
        alter table workshop_validation_runs enable trigger user;
      `);
    }
    await setAcceptedCountForTest(12);

    const second = await prepareOwnerRun();

    expect(first).toMatchObject({
      ok: true,
      value: {
        validationRunId: validationTestIds.validationRunId,
        created: true,
      },
    });
    expect(second).toMatchObject({
      ok: true,
      value: {
        validationRunId: validationTestIds.validationRunId,
        created: false,
        run: { status: 'queued' },
      },
    });
    const counts = await testDatabase.database.query<{
      acceptedCount: number;
      runs: number;
      snapshots: number;
    }>(`
      select
        (select accepted_count from workshop_validation_admission_windows
          where profile_id = $1) as "acceptedCount",
        (select count(*)::int from workshop_validation_runs) as runs,
        (select count(*)::int from workshop_validation_snapshots) as snapshots
    `, [profileId]);
    expect(counts.rows).toEqual([{
      acceptedCount: 12,
      runs: 2,
      snapshots: 32,
    }]);
  });

  it('verifies Draft wire integrity before freezing its current projection', async () => {
    const extendedEnvelope = {
      ...authoringDraftCodec.encode(createValidValidationDraft()),
      envelopeExtension: true,
      data: {
        ...createValidValidationDraft(),
        dataExtension: true,
      },
    };
    const encoded = sha256CanonicalJson(extendedEnvelope);
    const payloadBytes = new TextEncoder().encode(encoded.canonicalJson).byteLength;
    await testDatabase.database.exec(`
      alter table workshop_authoring_drafts
        disable trigger workshop_authoring_drafts_guard_update;
    `);
    await inTransaction(async (transaction) => {
      await transaction.update(workshopAuthoringDrafts).set({
        contentEnvelope: extendedEnvelope,
        contentHash: encoded.sha256,
        payloadBytes: payloadBytes + 1,
        baseContentHash: encoded.sha256,
        basePayloadBytes: payloadBytes + 1,
      }).where(eq(workshopAuthoringDrafts.draftId, validationTestIds.draftId));
      await transaction.update(workshopUnpublishedQuotaAllocations).set({
        contentBytes: payloadBytes + 1,
        updatedAt: new Date(),
      }).where(eq(
        workshopUnpublishedQuotaAllocations.packageRecordId,
        validationTestIds.packageRecordId,
      ));
    });
    await testDatabase.database.exec(`
      alter table workshop_authoring_drafts
        enable trigger workshop_authoring_drafts_guard_update;
    `);

    await expect(prepareOwnerRun()).resolves.toEqual({
      ok: false,
      code: 'SOURCE_BINDING_INVALID',
    });

    await testDatabase.database.exec(`
      alter table workshop_authoring_drafts
        disable trigger workshop_authoring_drafts_guard_update;
    `);
    await inTransaction(async (transaction) => {
      await transaction.update(workshopAuthoringDrafts).set({
        payloadBytes,
        basePayloadBytes: payloadBytes,
      }).where(eq(workshopAuthoringDrafts.draftId, validationTestIds.draftId));
      await transaction.update(workshopUnpublishedQuotaAllocations).set({
        contentBytes: payloadBytes,
        updatedAt: new Date(),
      }).where(eq(
        workshopUnpublishedQuotaAllocations.packageRecordId,
        validationTestIds.packageRecordId,
      ));
    });
    await testDatabase.database.exec(`
      alter table workshop_authoring_drafts
        enable trigger workshop_authoring_drafts_guard_update;
    `);
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });

    const claimed = await claimOwnerRun();
    if (!claimed.ok || claimed.value.kind !== 'claimed') {
      throw new Error('Expected claimed validation run');
    }
    expect(claimed.value.value.snapshot.sourceDraftHash).toBe(encoded.sha256);
    expect(claimed.value.value.snapshot.draft).toEqual(
      authoringDraftCodec.encode(createValidValidationDraft()),
    );
  });

  it('stores only Snapshot outer format and leaves nested semantics to its codec', async () => {
    const encoded = encodeValidationSnapshot(createValidValidationSnapshot());
    const envelope = structuredClone(encoded.envelope) as {
      schemaVersion: number;
      data: {
        trustedCatalog: { schemaVersion: number };
        catalogHash: string;
      };
    };
    envelope.data.trustedCatalog.schemaVersion = 2;
    envelope.data.catalogHash = sha256CanonicalJson(
      envelope.data.trustedCatalog,
    ).sha256;
    const identity = sha256CanonicalJson(envelope);
    const payloadBytes = new TextEncoder().encode(identity.canonicalJson).byteLength;
    const snapshotId = '01890d57-02d8-7cc1-98a1-123456789acf';
    const validationRunId = '01890d57-02d8-7cc1-98a1-123456789ace';

    await expect(testDatabase.database.query(`
      insert into workshop_validation_snapshots (
        snapshot_id, package_record_id, work_item_id, draft_id, revision,
        source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
        created_by_profile_id
      ) values ($1, $2, $3, $4, 7, $5, $6, $7::jsonb, $8, $9)
    `, [
      snapshotId,
      validationTestIds.packageRecordId,
      validationTestIds.workItemId,
      validationTestIds.draftId,
      encoded.envelope.data.sourceDraftHash,
      identity.sha256,
      JSON.stringify(envelope),
      payloadBytes,
      profileId,
    ])).resolves.toBeDefined();

    await expect(testDatabase.database.query(`
      insert into workshop_validation_runs (
        validation_run_id, snapshot_id, ruleset_version, created_by_profile_id
      ) values ($1, $2, $3, $4)
    `, [
      validationRunId,
      snapshotId,
      activeWorkshopValidationRuleset.rulesetVersion,
      profileId,
    ])).resolves.toBeDefined();
    // The read model projects the envelope identity, so it accepts this row's
    // outer format — the nested semantics are only reachable by decoding the body.
    await expect(inTransaction((transaction) => persistence.readRun(transaction, {
      actor,
      validationRunId,
    }))).resolves.toMatchObject({
      ok: true,
      value: { validationRunId, catalogHash: envelope.data.catalogHash },
    });

    // Execution still holds the whole envelope, so a nested-invalid snapshot
    // never reaches the rule runner.
    await expect(inTransaction((transaction) => persistence.claimRun(
      transaction,
      validationRunId,
      workflowRunId,
      claimToken,
    ))).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_INFRASTRUCTURE_FAILED',
    });
  });

  it('preserves a verified report wire hash while normalizing additive fields', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const claimed = await claimOwnerRun();
    if (!claimed.ok || claimed.value.kind !== 'claimed') {
      throw new Error('Expected claimed validation run');
    }
    const activeClaim = claimed.value.value;
    const report = await runValidationRuleset({
      validationRunId: activeClaim.claim.validationRunId,
      snapshotId: activeClaim.snapshotId,
      snapshotHash: activeClaim.snapshotHash,
      snapshot: activeClaim.snapshot,
      registry: activeWorkshopValidationRuleset,
    });
    const candidate = encodeValidatedSnapshotSubmissionCandidate({
      validationRunId: activeClaim.claim.validationRunId,
      snapshotId: activeClaim.snapshotId,
      snapshotHash: activeClaim.snapshotHash,
      rulesetVersion: activeClaim.rulesetVersion,
      snapshot: activeClaim.snapshot,
      report,
    });
    if (!candidate.success) throw new Error('Expected submission candidate');
    await expect(inTransaction((transaction) => persistence.finalizeRun(
      transaction,
      {
        claim: activeClaim.claim,
        report,
        submissionCandidate: {
          envelope: candidate.envelope,
          contentHash: candidate.contentHash,
          payloadBytes: candidate.payloadBytes,
          assetIds: candidate.assetIds,
        },
      },
    ))).resolves.toMatchObject({ ok: true });

    const normalizedEnvelope = encodeValidationExecutionReport(report).envelope;
    const extendedEnvelope = {
      ...normalizedEnvelope,
      envelopeExtension: true,
      data: {
        ...normalizedEnvelope.data,
        reportExtension: true,
      },
    };
    const extendedIdentity = sha256CanonicalJson(extendedEnvelope);
    await testDatabase.database.exec(`
      alter table workshop_validation_runs disable trigger user;
    `);
    try {
      await testDatabase.database.query(`
        update workshop_validation_runs
        set report_envelope = $1::jsonb, report_hash = $2
        where validation_run_id = $3
      `, [
        JSON.stringify(extendedEnvelope),
        extendedIdentity.sha256,
        validationTestIds.validationRunId,
      ]);
    } finally {
      await testDatabase.database.exec(`
        alter table workshop_validation_runs enable trigger user;
      `);
    }

    await expect(inTransaction((transaction) => persistence.readRun(
      transaction,
      {
        actor,
        validationRunId: validationTestIds.validationRunId,
      },
    ))).resolves.toEqual({
      ok: true,
      value: expect.objectContaining({
        reportHash: extendedIdentity.sha256,
        report,
      }),
    });

    await testDatabase.database.exec(`
      alter table workshop_validation_runs disable trigger user;
      update workshop_validation_runs
      set warning_count = 1
      where validation_run_id = '${validationTestIds.validationRunId}';
      alter table workshop_validation_runs enable trigger user;
    `);
    await expect(inTransaction((transaction) => persistence.readRun(
      transaction,
      {
        actor,
        validationRunId: validationTestIds.validationRunId,
      },
    ))).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_INFRASTRUCTURE_FAILED',
    });
  });

  it('fences claims and promotes the frozen terminal candidate exactly once', async () => {
    const catalogPort = createStaticWorkshopValidationCatalogPort<
      WorkshopDatabaseTransaction
    >(createValidTrustedCatalog());
    const prepared = await inTransaction(async (transaction) => {
      const catalog = await catalogPort.readCurrent(transaction);
      return admitAndPrepareRun(transaction, {
        actor,
        draftId: validationTestIds.draftId,
        expectedRevision: 7,
        snapshotId: validationTestIds.snapshotId,
        validationRunId: validationTestIds.validationRunId,
        catalog,
        registry: activeWorkshopValidationRuleset,
      });
    });
    expect(prepared).toMatchObject({
      ok: true,
      value: {
        validationRunId: validationTestIds.validationRunId,
        created: true,
        run: { status: 'queued' },
      },
    });

    const claimed = await inTransaction((transaction) => persistence.claimRun(
      transaction,
      validationTestIds.validationRunId,
      workflowRunId,
      claimToken,
    ));
    expect(claimed.ok && claimed.value.kind).toBe('claimed');
    if (!claimed.ok || claimed.value.kind !== 'claimed') return;
    const activeClaim = claimed.value.value;

    await expect(inTransaction((transaction) => persistence.renewRunClaim(
      transaction,
      activeClaim.claim,
    ))).resolves.toEqual({ ok: true, value: activeClaim.claim });
    await expect(inTransaction((transaction) => persistence.renewRunClaim(
      transaction,
      { ...activeClaim.claim, claimToken: staleClaimToken },
    ))).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_INFRASTRUCTURE_FAILED',
    });
    await expect(inTransaction((transaction) => persistence.renewRunClaim(
      transaction,
      { ...activeClaim.claim, claimGeneration: activeClaim.claim.claimGeneration + 1 },
    ))).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_INFRASTRUCTURE_FAILED',
    });

    const report = await runValidationRuleset({
      validationRunId: activeClaim.claim.validationRunId,
      snapshotId: activeClaim.snapshotId,
      snapshotHash: activeClaim.snapshotHash,
      snapshot: activeClaim.snapshot,
      registry: activeWorkshopValidationRuleset,
    });
    const candidate = encodeValidatedSnapshotSubmissionCandidate({
      validationRunId: activeClaim.claim.validationRunId,
      snapshotId: activeClaim.snapshotId,
      snapshotHash: activeClaim.snapshotHash,
      rulesetVersion: activeClaim.rulesetVersion,
      snapshot: activeClaim.snapshot,
      report,
    });
    expect(candidate.success).toBe(true);
    if (!candidate.success) return;

    const finalized = await inTransaction((transaction) => persistence.finalizeRun(
      transaction,
      {
        claim: activeClaim.claim,
        report,
        submissionCandidate: {
          envelope: candidate.envelope,
          contentHash: candidate.contentHash,
          payloadBytes: candidate.payloadBytes,
          assetIds: candidate.assetIds,
        },
      },
    ));
    expect(finalized.ok && finalized.value.status).toBe('completed');

    const submitted = await inTransaction(async (transaction) => {
      const begun = await persistence.beginSubmission(transaction, {
        actor,
        draftId: validationTestIds.draftId,
        expectedRevision: 7,
      });
      if (!begun.ok || begun.value.kind !== 'locked') return begun;
      const catalog = await catalogPort.readCurrent(transaction);
      const loaded = await persistence.loadSubmissionCandidate(transaction, {
        target: begun.value.target,
        catalogHash: catalog.catalogHash,
        registry: activeWorkshopValidationRuleset,
      });
      if (!loaded.ok) return loaded;
      return persistence.promoteSubmission(transaction, {
        actor,
        target: begun.value.target,
        candidate: loaded.value,
        submissionId,
        content: loaded.value.content,
      });
    });
    expect(submitted).toMatchObject({
      ok: true,
      value: {
        submission: {
          submissionId,
          workItemStatus: 'awaiting_review',
          changed: true,
        },
        cleanupOutboxIds: [],
      },
    });

    const databaseState = await inTransaction(async (transaction) => {
      const [draft] = await transaction.select().from(workshopAuthoringDrafts).where(eq(
        workshopAuthoringDrafts.draftId,
        validationTestIds.draftId,
      ));
      const [workflow] = await transaction.select().from(
        workshopPackageVersionWorkflows,
      ).where(eq(
        workshopPackageVersionWorkflows.workItemId,
        validationTestIds.workItemId,
      ));
      const [usage] = await transaction.select().from(workshopProfileUsage).where(eq(
        workshopProfileUsage.profileId,
        profileId,
      ));
      const [submission] = await transaction.select().from(workshopSubmissions);
      const [run] = await transaction.select().from(workshopValidationRuns);
      return { draft, workflow, usage, submission, run };
    });
    expect(databaseState.draft.frozenAt).not.toBeNull();
    expect(databaseState.workflow.status).toBe('awaiting_review');
    expect(databaseState.usage.unpublishedContentBytes).toBe(candidate.payloadBytes);
    expect(databaseState.submission.reviewQueueSummaryEnvelope).toEqual({
      schemaVersion: 1,
      data: {
        packageId: candidate.data.package.id,
        packageType: candidate.data.package.type,
        version: candidate.data.package.version,
        displayName: candidate.data.package.displayName,
      },
    });
    expect(databaseState.run.submissionCandidateEnvelope).toEqual(candidate.envelope);

    const replay = await inTransaction((transaction) => persistence.beginSubmission(
      transaction,
      {
        actor,
        draftId: validationTestIds.draftId,
        expectedRevision: 7,
      },
    ));
    expect(replay).toMatchObject({
      ok: true,
      value: {
        kind: 'replay',
        submission: { submissionId, changed: false },
      },
    });
  });

  it('conceals owner validation facts from a foreign publisher', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const foreignActor: WorkshopActor = {
      profileId: '01890d57-02d8-7cc1-98a1-123456789aae',
      publisherId: `pub_v1_${'c'.repeat(32)}`,
      status: 'active',
      roles: [],
    };
    const foreignPrepare = await inTransaction(async (transaction) => {
      const catalog = await catalogPort().readCurrent(transaction);
      return persistence.prepareRun(transaction, {
        actor: foreignActor,
        draftId: validationTestIds.draftId,
        expectedRevision: 7,
        snapshotId: '01890d57-02d8-7cc1-98a1-123456789aaf',
        validationRunId: '01890d57-02d8-7cc1-98a1-123456789ab0',
        catalog,
        registry: activeWorkshopValidationRuleset,
        admission: {
          kind: 'admitted',
          actor: foreignActor,
          draftId: validationTestIds.draftId,
          expectedRevision: 7,
          rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
        },
      });
    });
    expect(foreignPrepare).toEqual({ ok: false, code: 'DRAFT_NOT_FOUND' });
    await expect(inTransaction((transaction) => persistence.readRun(transaction, {
      actor: foreignActor,
      validationRunId: validationTestIds.validationRunId,
    }))).resolves.toEqual({ ok: false, code: 'VALIDATION_RUN_NOT_FOUND' });
    await expect(inTransaction((transaction) => persistence.beginSubmission(transaction, {
      actor: foreignActor,
      draftId: validationTestIds.draftId,
      expectedRevision: 7,
    }))).resolves.toEqual({ ok: false, code: 'DRAFT_NOT_FOUND' });
    const counts = await testDatabase.database.query<{
      runs: number;
      submissions: number;
    }>(`
      select
        (select count(*)::int from workshop_validation_runs) as runs,
        (select count(*)::int from workshop_submissions) as submissions
    `);
    expect(counts.rows[0]).toEqual({ runs: 1, submissions: 0 });
  });

  it('persists blocked runs without a candidate and refuses submission', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const claimed = await claimOwnerRun();
    if (!claimed.ok || claimed.value.kind !== 'claimed') throw new Error('Expected claim');
    const activeClaim = claimed.value.value;
    const blockedRule = activeWorkshopValidationRuleset.rules[0]!.definition;
    const report = validationExecutionReportDataSchemaV1.parse({
      validationRunId: activeClaim.claim.validationRunId,
      snapshotId: activeClaim.snapshotId,
      draftId: activeClaim.snapshot.draftId,
      revision: activeClaim.snapshot.revision,
      sourceDraftHash: activeClaim.snapshot.sourceDraftHash,
      snapshotHash: activeClaim.snapshotHash,
      catalogHash: activeClaim.snapshot.catalogHash,
      rulesetVersion: activeClaim.rulesetVersion,
      status: 'completed',
      findings: [{
        source: 'validation',
        ruleId: blockedRule.ruleId,
        ruleVersion: blockedRule.ruleVersion,
        code: 'test_blocked',
        severity: 'error',
        message: 'The package is blocked for this test.',
        locator: packageLocator('/version'),
        relatedLocators: [],
      }],
      summary: { errorCount: 1, warningCount: 0, infoCount: 0, gate: 'blocked' },
    });
    await expect(inTransaction((transaction) => persistence.finalizeRun(transaction, {
      claim: activeClaim.claim,
      report,
      submissionCandidate: null,
    }))).resolves.toMatchObject({ ok: true, value: { status: 'completed' } });
    const attempted = await inTransaction(async (transaction) => {
      const begun = await persistence.beginSubmission(transaction, {
        actor,
        draftId: validationTestIds.draftId,
        expectedRevision: 7,
      });
      if (!begun.ok || begun.value.kind !== 'locked') return begun;
      return persistence.loadSubmissionCandidate(transaction, {
        target: begun.value.target,
        catalogHash: (await catalogPort().readCurrent(transaction)).catalogHash,
        registry: activeWorkshopValidationRuleset,
      });
    });
    expect(attempted).toEqual({ ok: false, code: 'VALIDATION_BLOCKED' });
    const [run] = (await testDatabase.database.query<{
      submission_candidate_envelope: unknown;
      submission_content_hash: string | null;
      submission_payload_bytes: number | null;
    }>(`
      select submission_candidate_envelope, submission_content_hash,
        submission_payload_bytes
      from workshop_validation_runs
      where validation_run_id = $1
    `, [validationTestIds.validationRunId])).rows;
    expect(run).toEqual({
      submission_candidate_envelope: null,
      submission_content_hash: null,
      submission_payload_bytes: null,
    });
  });

  it('excludes failed runs from reuse and creates a fresh queued attempt', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const claimed = await claimOwnerRun();
    if (!claimed.ok || claimed.value.kind !== 'claimed') throw new Error('Expected claim');
    const activeClaim = claimed.value.value;
    const failedReport = validationExecutionReportDataSchemaV1.parse({
      validationRunId: activeClaim.claim.validationRunId,
      snapshotId: activeClaim.snapshotId,
      draftId: activeClaim.snapshot.draftId,
      revision: activeClaim.snapshot.revision,
      sourceDraftHash: activeClaim.snapshot.sourceDraftHash,
      snapshotHash: activeClaim.snapshotHash,
      catalogHash: activeClaim.snapshot.catalogHash,
      rulesetVersion: activeClaim.rulesetVersion,
      status: 'failed',
      failure: {
        code: 'rule_execution_failed',
        message: 'The test runner failed safely.',
        retryable: true,
      },
    });
    await expect(inTransaction((transaction) => persistence.finalizeRun(transaction, {
      claim: activeClaim.claim,
      report: failedReport,
      submissionCandidate: null,
    }))).resolves.toMatchObject({ ok: true, value: { status: 'failed' } });

    const retryRunId = '01890d57-02d8-7cc1-98a1-123456789ab0';
    const retried = await inTransaction(async (transaction) => admitAndPrepareRun(
      transaction,
      {
        actor,
        draftId: validationTestIds.draftId,
        expectedRevision: 7,
        snapshotId: '01890d57-02d8-7cc1-98a1-123456789aaf',
        validationRunId: retryRunId,
        catalog: await catalogPort().readCurrent(transaction),
        registry: activeWorkshopValidationRuleset,
      },
    ));
    expect(retried).toMatchObject({
      ok: true,
      value: {
        validationRunId: retryRunId,
        created: true,
        run: { status: 'queued' },
      },
    });
    const attempts = await testDatabase.database.query<{
      validation_run_id: string;
      status: string;
    }>(`
      select validation_run_id, status from workshop_validation_runs
      order by validation_run_id
    `);
    expect(attempts.rows).toEqual(expect.arrayContaining([
      { validation_run_id: validationTestIds.validationRunId, status: 'failed' },
      { validation_run_id: retryRunId, status: 'queued' },
    ]));
  });

  it('rejects stale claim generations and terminal candidate tuple tampering', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const firstClaim = await claimOwnerRun();
    if (!firstClaim.ok || firstClaim.value.kind !== 'claimed') throw new Error('Expected claim');
    const oldClaim = firstClaim.value.value.claim;
    await testDatabase.database.exec(`
      alter table workshop_validation_runs
        disable trigger workshop_validation_runs_execution_guard;
      update workshop_validation_runs
      set claim_acquired_at = statement_timestamp() - interval '46 seconds',
          claim_expires_at = statement_timestamp() - interval '1 second',
          updated_at = statement_timestamp()
      where validation_run_id = '${validationTestIds.validationRunId}';
      alter table workshop_validation_runs
        enable trigger workshop_validation_runs_execution_guard;
    `);
    const secondClaim = await claimOwnerRun(staleClaimToken);
    if (!secondClaim.ok || secondClaim.value.kind !== 'claimed') {
      throw new Error('Expected takeover claim');
    }
    expect(secondClaim.value.value.claim.claimGeneration).toBe(2);
    await expect(inTransaction((transaction) => persistence.renewRunClaim(
      transaction,
      oldClaim,
    ))).resolves.toEqual({ ok: false, code: 'VALIDATION_INFRASTRUCTURE_FAILED' });

    const activeClaim = secondClaim.value.value;
    const report = await runValidationRuleset({
      validationRunId: activeClaim.claim.validationRunId,
      snapshotId: activeClaim.snapshotId,
      snapshotHash: activeClaim.snapshotHash,
      snapshot: activeClaim.snapshot,
      registry: activeWorkshopValidationRuleset,
    });
    const candidate = encodeValidatedSnapshotSubmissionCandidate({
      validationRunId: activeClaim.claim.validationRunId,
      snapshotId: activeClaim.snapshotId,
      snapshotHash: activeClaim.snapshotHash,
      rulesetVersion: activeClaim.rulesetVersion,
      snapshot: activeClaim.snapshot,
      report,
    });
    if (!candidate.success) throw new Error('Expected candidate');
    const validContent = {
      envelope: candidate.envelope,
      contentHash: candidate.contentHash,
      payloadBytes: candidate.payloadBytes,
      assetIds: candidate.assetIds,
    };
    await expect(inTransaction((transaction) => persistence.finalizeRun(transaction, {
      claim: oldClaim,
      report,
      submissionCandidate: validContent,
    }))).resolves.toEqual({ ok: false, code: 'VALIDATION_INFRASTRUCTURE_FAILED' });
    const mismatchedReport = validationExecutionReportDataSchemaV1.parse({
      ...report,
      snapshotHash: '0'.repeat(64),
    });
    await expect(inTransaction((transaction) => persistence.finalizeRun(transaction, {
      claim: activeClaim.claim,
      report: mismatchedReport,
      submissionCandidate: validContent,
    }))).resolves.toEqual({ ok: false, code: 'VALIDATION_INFRASTRUCTURE_FAILED' });
    const driftedEnvelope = submissionContentCodec.encode({
      ...candidate.data,
      readme: candidate.data.readme === null
        ? 'Unvalidated content'
        : `${candidate.data.readme}\nUnvalidated content`,
    });
    const driftedIdentity = sha256CanonicalJson(driftedEnvelope);
    const driftedContent = {
      envelope: driftedEnvelope,
      contentHash: driftedIdentity.sha256,
      payloadBytes: new TextEncoder().encode(driftedIdentity.canonicalJson).byteLength,
      assetIds: candidate.assetIds,
    };
    await expect(inTransaction((transaction) => persistence.finalizeRun(transaction, {
      claim: activeClaim.claim,
      report,
      submissionCandidate: driftedContent,
    }))).resolves.toEqual({ ok: false, code: 'VALIDATION_INFRASTRUCTURE_FAILED' });
    const invalidEnvelope = structuredClone(candidate.envelope) as Record<string, unknown>;
    invalidEnvelope.unexpected = true;
    for (const invalidContent of [
      { ...validContent, envelope: invalidEnvelope },
      { ...validContent, contentHash: '0'.repeat(64) },
      { ...validContent, payloadBytes: validContent.payloadBytes + 1 },
    ]) {
      await expect(inTransaction((transaction) => persistence.finalizeRun(transaction, {
        claim: activeClaim.claim,
        report,
        submissionCandidate: invalidContent,
      }))).resolves.toEqual({ ok: false, code: 'VALIDATION_INFRASTRUCTURE_FAILED' });
    }
    await expect(inTransaction((transaction) => persistence.renewRunClaim(
      transaction,
      activeClaim.claim,
    ))).resolves.toEqual({ ok: true, value: activeClaim.claim });
    await expect(inTransaction((transaction) => persistence.finalizeRun(transaction, {
      claim: activeClaim.claim,
      report,
      submissionCandidate: validContent,
    }))).resolves.toMatchObject({ ok: true, value: { status: 'completed' } });

    await testDatabase.database.exec(`
      alter table workshop_validation_runs disable trigger user;
    `);
    try {
      await testDatabase.database.query(`
        update workshop_validation_runs
        set submission_candidate_envelope = $1::jsonb,
          submission_content_hash = $2,
          submission_payload_bytes = $3
        where validation_run_id = $4
      `, [
        JSON.stringify(driftedEnvelope),
        driftedIdentity.sha256,
        driftedContent.payloadBytes,
        validationTestIds.validationRunId,
      ]);
    } finally {
      await testDatabase.database.exec(`
        alter table workshop_validation_runs enable trigger user;
      `);
    }
    const loaded = await inTransaction(async (transaction) => {
      const begun = await persistence.beginSubmission(transaction, {
        actor,
        draftId: validationTestIds.draftId,
        expectedRevision: 7,
      });
      if (!begun.ok || begun.value.kind !== 'locked') return begun;
      return persistence.loadSubmissionCandidate(transaction, {
        target: begun.value.target,
        catalogHash: (await catalogPort().readCurrent(transaction)).catalogHash,
        registry: activeWorkshopValidationRuleset,
      });
    });
    expect(loaded).toEqual({
      ok: false,
      code: 'VALIDATION_INFRASTRUCTURE_FAILED',
    });
  });

  it('keeps used private assets charged through submission and preserves author previews', async () => {
    await installActivePrivateAsset({
      assetId: usedAssetId,
      privateObjectId: usedObjectId,
      uploadIntentId: usedIntentId,
      clientRequestId: usedClientRequestId,
      leaseId: usedLeaseId,
      sha256: 'f'.repeat(64),
    });
    await installActivePrivateAsset({
      assetId: unusedAssetId,
      privateObjectId: unusedObjectId,
      uploadIntentId: unusedIntentId,
      clientRequestId: unusedClientRequestId,
      leaseId: unusedLeaseId,
      sha256: 'e'.repeat(64),
    });
    const usedAssetKey = `asset_${usedAssetId}`;
    const unusedAssetKey = `asset_${unusedAssetId}`;
    const draft = authoringDraftDataSchemaV2.parse({
      ...createValidValidationDraft(),
      readme: '![Snow](assets/snow.webp)',
      assets: {
        [usedAssetKey]: {
          label: 'Snow',
          path: 'assets/snow.webp',
          blobId: `sha256:${'f'.repeat(64)}`,
          source: {
            kind: 'draft_private',
            privateObjectId: usedObjectId,
            blobId: `sha256:${'f'.repeat(64)}`,
          },
        },
        [unusedAssetKey]: {
          label: 'Unused',
          path: 'assets/unused.webp',
          blobId: `sha256:${'e'.repeat(64)}`,
          source: {
            kind: 'draft_private',
            privateObjectId: unusedObjectId,
            blobId: `sha256:${'e'.repeat(64)}`,
          },
        },
      },
    });
    const draftEnvelope = authoringDraftCodec.encode(draft);
    const encodedDraft = sha256CanonicalJson(draftEnvelope);
    const payloadBytes = new TextEncoder().encode(encodedDraft.canonicalJson).byteLength;
    await testDatabase.database.exec(`
      alter table workshop_authoring_drafts disable trigger user;
    `);
    try {
      await inTransaction(async (transaction) => {
        await transaction.update(workshopAuthoringDrafts).set({
          revision: 8,
          contentEnvelope: draftEnvelope,
          contentHash: encodedDraft.sha256,
          payloadBytes,
          baseContentHash: encodedDraft.sha256,
          basePayloadBytes: payloadBytes,
          updatedAt: new Date(),
        }).where(eq(workshopAuthoringDrafts.draftId, validationTestIds.draftId));
        await transaction.update(workshopUnpublishedQuotaAllocations).set({
          contentBytes: payloadBytes,
          updatedAt: new Date(),
        }).where(eq(
          workshopUnpublishedQuotaAllocations.packageRecordId,
          validationTestIds.packageRecordId,
        ));
        await transaction.insert(workshopDraftPrivateImageReferences).values([
          {
            draftId: validationTestIds.draftId,
            assetId: usedAssetId,
            privateObjectId: usedObjectId,
            packageRecordId: validationTestIds.packageRecordId,
          },
          {
            draftId: validationTestIds.draftId,
            assetId: unusedAssetId,
            privateObjectId: unusedObjectId,
            packageRecordId: validationTestIds.packageRecordId,
          },
        ]);
        const attachedAt = new Date();
        for (const [uploadIntentId, assetId, fingerprint] of [
          [usedIntentId, usedAssetId, 'a'.repeat(64)],
          [unusedIntentId, unusedAssetId, 'b'.repeat(64)],
        ] as const) {
          await transaction.update(workshopImageUploadIntents).set({
            state: 'attached',
            attachmentFingerprint: fingerprint,
            attachedAssetId: assetId,
            attachedDraftRevision: 8,
            attachedAt,
            updatedAt: attachedAt,
          }).where(eq(
            workshopImageUploadIntents.uploadIntentId,
            uploadIntentId,
          ));
        }
      });
    } finally {
      await testDatabase.database.exec(`
        alter table workshop_authoring_drafts enable trigger user;
      `);
    }

    const productionPersistence = createDrizzleWorkshopValidationPersistence({
      blobEnvironment: 'production',
      releaseAuthoringSnapshotDecoder,
    });
    await expect(prepareOwnerRun(8, productionPersistence)).resolves.toEqual({
      ok: false,
      code: 'SOURCE_BINDING_INVALID',
    });
    await expect(prepareOwnerRun(8)).resolves.toMatchObject({ ok: true });
    const claimed = await claimOwnerRun();
    if (!claimed.ok || claimed.value.kind !== 'claimed') throw new Error('Expected claim');
    const activeClaim = claimed.value.value;
    const report = await runValidationRuleset({
      validationRunId: activeClaim.claim.validationRunId,
      snapshotId: activeClaim.snapshotId,
      snapshotHash: activeClaim.snapshotHash,
      snapshot: activeClaim.snapshot,
      registry: activeWorkshopValidationRuleset,
    });
    const candidate = encodeValidatedSnapshotSubmissionCandidate({
      validationRunId: activeClaim.claim.validationRunId,
      snapshotId: activeClaim.snapshotId,
      snapshotHash: activeClaim.snapshotHash,
      rulesetVersion: activeClaim.rulesetVersion,
      snapshot: activeClaim.snapshot,
      report,
    });
    if (!candidate.success) throw new Error('Expected candidate');
    expect(candidate.assetIds).toEqual([usedAssetKey]);
    await inTransaction((transaction) => persistence.finalizeRun(transaction, {
      claim: activeClaim.claim,
      report,
      submissionCandidate: {
        envelope: candidate.envelope,
        contentHash: candidate.contentHash,
        payloadBytes: candidate.payloadBytes,
        assetIds: candidate.assetIds,
      },
    }));
    const promotionGrowthBytes = candidate.payloadBytes - payloadBytes;
    expect(promotionGrowthBytes).toBeGreaterThan(0);
    const quotaFiller = encodeQuotaFillerDraft(
      WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES - candidate.payloadBytes + 1,
    );
    await inTransaction(async (transaction) => {
      await transaction.insert(workshopPackages).values({
        packageRecordId: quotaFillerPackageRecordId,
        type: 'mod',
        slug: 'quota_filler',
        ownerProfileId: profileId,
        publisherId,
        createdByProfileId: profileId,
      });
      await transaction.insert(workshopPackageVersionWorkflows).values({
        workItemId: quotaFillerWorkItemId,
        packageRecordId: quotaFillerPackageRecordId,
        status: 'draft',
        createdByProfileId: profileId,
      });
      await transaction.insert(workshopAuthoringDrafts).values({
        draftId: quotaFillerDraftId,
        workItemId: quotaFillerWorkItemId,
        contentEnvelope: quotaFiller.envelope,
        contentHash: quotaFiller.contentHash,
        payloadBytes: quotaFiller.payloadBytes,
        baseContentHash: quotaFiller.contentHash,
        basePayloadBytes: quotaFiller.payloadBytes,
        createdByProfileId: profileId,
        updatedByProfileId: profileId,
      });
      await transaction.insert(workshopUnpublishedQuotaAllocations).values({
        packageRecordId: quotaFillerPackageRecordId,
        workItemId: quotaFillerWorkItemId,
        contentOwnerProfileId: profileId,
        contentBytes: quotaFiller.payloadBytes,
      });
    });

    const promote = () => inTransaction(async (transaction) => {
      const begun = await persistence.beginSubmission(transaction, {
        actor,
        draftId: validationTestIds.draftId,
        expectedRevision: 8,
      });
      if (!begun.ok || begun.value.kind !== 'locked') return begun;
      const loaded = await persistence.loadSubmissionCandidate(transaction, {
        target: begun.value.target,
        catalogHash: (await catalogPort().readCurrent(transaction)).catalogHash,
        registry: activeWorkshopValidationRuleset,
      });
      if (!loaded.ok) return loaded;
      return persistence.promoteSubmission(transaction, {
        actor,
        target: begun.value.target,
        candidate: loaded.value,
        submissionId,
        content: loaded.value.content,
      });
    });
    await expect(promote()).resolves.toEqual({
      ok: false,
      code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED',
    });
    await expect(inTransaction(async (transaction) => ({
      draft: (await transaction.select({
        frozenAt: workshopAuthoringDrafts.frozenAt,
      }).from(workshopAuthoringDrafts).where(eq(
        workshopAuthoringDrafts.draftId,
        validationTestIds.draftId,
      )))[0],
      submissions: await transaction.select().from(workshopSubmissions),
    }))).resolves.toEqual({
      draft: { frozenAt: null },
      submissions: [],
    });
    await inTransaction(async (transaction) => {
      await transaction.delete(workshopPackages).where(eq(
        workshopPackages.packageRecordId,
        quotaFillerPackageRecordId,
      ));
    });

    const submitted = await promote();
    expect(submitted).toMatchObject({
      ok: true,
      value: {
        submission: { changed: true },
        cleanupOutboxIds: [expect.any(String)],
      },
    });

    const state = await inTransaction(async (transaction) => ({
      draftReferences: await transaction.select().from(
        workshopDraftPrivateImageReferences,
      ),
      submissionReferences: await transaction.select().from(
        workshopSubmissionPrivateImageReferences,
      ),
      cleanupOutbox: await transaction.select({
        topic: workshopCleanupOutbox.topic,
        aggregateId: workshopCleanupOutbox.aggregateId,
      }).from(workshopCleanupOutbox),
      objects: await transaction.select({
        privateObjectId: workshopPrivateImageObjects.privateObjectId,
        state: workshopPrivateImageObjects.state,
        referenceCount: workshopPrivateImageObjects.referenceCount,
        mutableReferenceCount: workshopPrivateImageObjects.mutableReferenceCount,
        quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
        unreferencedAt: workshopPrivateImageObjects.unreferencedAt,
      }).from(workshopPrivateImageObjects).orderBy(
        asc(workshopPrivateImageObjects.privateObjectId),
      ),
      usage: (await transaction.select().from(workshopProfileUsage).where(eq(
        workshopProfileUsage.profileId,
        profileId,
      )))[0]!,
    }));
    expect(state.draftReferences).toHaveLength(0);
    expect(state.submissionReferences).toHaveLength(1);
    expect(state.submissionReferences[0]?.assetId).toBe(usedAssetId);
    expect(state.cleanupOutbox).toEqual([{
      topic: 'asset_gc',
      aggregateId: unusedObjectId,
    }]);
    expect(state.objects).toEqual([
      expect.objectContaining({
        privateObjectId: usedObjectId,
        state: 'active',
        referenceCount: 1,
        mutableReferenceCount: 0,
        quotaReleasedAt: null,
        unreferencedAt: null,
      }),
      expect.objectContaining({
        privateObjectId: unusedObjectId,
        state: 'pending_delete',
        referenceCount: 0,
        mutableReferenceCount: 0,
        quotaReleasedAt: null,
        unreferencedAt: expect.any(Date),
      }),
    ]);
    expect(state.usage.unpublishedContentBytes).toBe(candidate.payloadBytes);
    expect(state.usage.unpublishedPrivateBlobBytes).toBe(8192);

    const imagePersistence = createDrizzleWorkshopImagePreviewPersistence();
    await expect(inTransaction((transaction) => (
      imagePersistence.getDraftAssetPreviewDescriptor(transaction, {
        actor,
        environment: 'preview',
        draftId: validationTestIds.draftId,
        assetId: usedAssetKey,
      })
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        store: 'private',
        blobId: `sha256:${'f'.repeat(64)}`,
        sha256: 'f'.repeat(64),
        mimeType: 'image/webp',
        width: 64,
        height: 64,
        byteLength: 4096,
        etag: `etag-${usedAssetId}`,
      },
    });
    await expect(inTransaction((transaction) => (
      imagePersistence.getDraftAssetPreviewDescriptor(transaction, {
        actor: otherActor,
        environment: 'preview',
        draftId: validationTestIds.draftId,
        assetId: usedAssetKey,
      })
    ))).resolves.toEqual({ ok: false, code: 'ASSET_NOT_FOUND' });
  });
});
