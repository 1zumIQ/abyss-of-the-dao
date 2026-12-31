import { canonicalJsonIdentity, canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { beforeEach, describe, expect, it } from 'vitest';

import { lowerWorkshopEntryOperations } from '@daoyuan/domain/entry-content';
import { authoringDraftCodec, authoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';
import {
  createDrizzleWorkshopImagePreviewPersistence,
} from '@daoyuan/editor/authoring/server/drizzle-image-preview-persistence';
import {
  readAuthoringEditorPageBundle,
  readAuthoringEditorShell,
} from '@daoyuan/editor/authoring/server/editor-query';
import { DYMOD_MAX_CSS_FILE_BYTES } from '@daoyuan/domain/dymod/build-profile';
import {
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  submissionContentCodec,
} from '@daoyuan/domain/submission/content';
import {
  validationExecutionReportDataSchemaV1,
} from '@daoyuan/validation/domain';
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
} from '@daoyuan/database/workshop/schema';
import {
  expectValidationSnapshotEnvelopesAreProjected,
  inLoggedTransaction,
  type QueryLogEntry,
} from '@daoyuan/database/testing/workshop/query-log';
import { asc, eq, sql } from 'drizzle-orm';

import { activeWorkshopValidationRuleset } from '@daoyuan/rules/submission';
import {
  encodeValidationExecutionReport,
} from '@daoyuan/validation/server/canonical';
import { createStaticWorkshopValidationCatalogPort, encodeValidationSnapshotFixture } from '@daoyuan/validation/testing/static-catalog';
import { createDrizzleWorkshopValidationPersistence } from '@daoyuan/validation/server/drizzle-persistence';
import type { ActiveValidationRun } from '@daoyuan/validation/server/persistence';
import {
  createWorkshopValidationReconciler,
  isValidationWorkflowStartPending,
} from '@daoyuan/validation/server/workflow-start';
import { encodeSubmissionCandidate } from '@daoyuan/validation/server/submission-projection';
import {
  createValidTrustedCatalog,
  createValidStoredValidationSnapshot,
  createTestEntryContentStore,
  createValidValidationDraft,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import { runValidationRuleset } from '@daoyuan/validation/server/runner';
import { packageLocator } from '@daoyuan/rules/submission/findings';
import { unwrapValidationPersistenceResult } from '@daoyuan/validation/server/persistence-result';
import { drizzleDraftAdmission } from '@daoyuan/editor/authoring/server/drizzle-draft-admission';
import {
  seedWorkshopValidationRun,
  seedWorkshopValidationSnapshot,
} from '@daoyuan/database/testing/workshop/fixtures';

import {
  encodeWorkshopDraft,
  seedReadyPrivateImage,
  seedWorkshopAccounts,
  seedWorkshopModDraft,
  openWorkshopPersistenceDatabasePerTest,
} from '../../../../../../tooling/testing/workshop-persistence-fixture';

const profileId = '01890d57-02d8-7cc1-98a1-123456789aa0';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const submissionId = '01890d57-02d8-7cc1-98a1-123456789aa3';
const usedAssetId = '01890d57-02d8-7cc1-98a1-123456789aa4';
const usedObjectId = '01890d57-02d8-7cc1-98a1-123456789aa5';
const usedIntentId = '01890d57-02d8-7cc1-98a1-123456789aa6';
const usedClientRequestId = '01890d57-02d8-7cc1-98a1-123456789aa7';
const unusedAssetId = '01890d57-02d8-7cc1-98a1-123456789aa9';
const unusedObjectId = '01890d57-02d8-7cc1-98a1-123456789aba';
const unusedIntentId = '01890d57-02d8-7cc1-98a1-123456789abb';
const unusedClientRequestId = '01890d57-02d8-7cc1-98a1-123456789abc';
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

const testDatabase = openWorkshopPersistenceDatabasePerTest();
const { inTransaction } = testDatabase;
let persistence: ReturnType<typeof createDrizzleWorkshopValidationPersistence>;
type PrepareRunInput = Omit<Parameters<typeof persistence.prepareRun>[1], 'admission'>
  & Omit<Parameters<typeof persistence.admitRunPreparation>[1], 'catalogHash'>;

function catalogPort() {
  return createStaticWorkshopValidationCatalogPort<WorkshopDatabaseTransaction>(
    createValidTrustedCatalog(),
  );
}

function encodeQuotaFillerDraft(targetPayloadBytes: number) {
  const stylePaths = Array.from(
    { length: Math.ceil(targetPayloadBytes / DYMOD_MAX_CSS_FILE_BYTES) },
    (_, index) => `assets/quota${index}.css`,
  );
  const baseDraft = authoringDraftDataSchema.parse({
    ...createValidValidationDraft(),
    displayName: 'Quota filler',
    summary: 'Consumes the remaining unpublished-content quota in this fixture.',
    entries: {},
    ordering: {
      openingPresetOrder: [],
      worldbookOrder: [],
      regexOrder: [],
      styleOrder: stylePaths,
      scriptOrder: [],
    },
    styles: Object.fromEntries(stylePaths.map((path) => [path, ''])),
  });
  const baseEnvelope = authoringDraftCodec.encode(baseDraft);
  const basePayloadBytes = new TextEncoder().encode(
    canonicalJsonIdentity(baseEnvelope).canonicalJson,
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
  const draft = authoringDraftDataSchema.parse({ ...baseDraft, styles });
  const envelope = authoringDraftCodec.encode(draft);
  const encoded = canonicalJsonIdentity(envelope);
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
  const admission = await runtimePersistence.admitRunPreparation(transaction, {
    actor: record.actor,
    draftId: record.draftId,
    expectedRevision: record.expectedRevision,
    catalogHash: record.catalog.catalogHash,
    rulesetVersion: record.rulesetVersion,
  });
  if (!admission.ok) return admission;
  if (admission.value.kind === 'reused') {
    return { ok: true as const, value: admission.value.prepared };
  }
  return runtimePersistence.prepareRun(transaction, {
    admission: admission.value,
    snapshotId: record.snapshotId,
    validationRunId: record.validationRunId,
    catalog: record.catalog,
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
    rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
  }, runtimePersistence));
}

async function beginOwnerExecution() {
  return inTransaction((transaction) => persistence.beginExecution(
    transaction,
    validationTestIds.validationRunId,
  ));
}

async function executePassingExecution(execution: ActiveValidationRun) {
  const report = await runValidationRuleset({
    validationRunId: execution.validationRunId,
    snapshotId: execution.snapshotId,
    snapshotHash: execution.snapshotHash,
    snapshot: execution.snapshot,
    registry: activeWorkshopValidationRuleset,
    entryContent: createTestEntryContentStore().resolver,
  });
  const candidate = encodeSubmissionCandidate(execution.snapshot);
  if (candidate === null) throw new Error('Expected a passing submission candidate');
  return { report, candidate };
}

function promoteOwnerRun(expectedRevision: number) {
  return inTransaction(async (transaction) => {
    const begun = await persistence.beginSubmission(transaction, {
      actor,
      draftId: validationTestIds.draftId,
      expectedRevision,
    });
    if (!begun.ok || begun.value.kind !== 'locked') return begun;
    const currentCatalog = await catalogPort().readCurrent(transaction);
    const loaded = await persistence.loadSubmissionCandidate(transaction, {
      target: begun.value.target,
      catalogHash: currentCatalog.catalogHash,
      registry: activeWorkshopValidationRuleset,
    });
    if (!loaded.ok) return loaded;
    return persistence.promoteSubmission(transaction, { candidate: loaded.value, submissionId });
  });
}

/** Changes the stored run behind its triggers, as drift would. */
async function tamperOwnerRun(assignments: string, values: readonly (string | number)[]): Promise<void> {
  await testDatabase.database.exec('alter table workshop_validation_runs disable trigger user');
  try {
    await testDatabase.database.query(
      `update workshop_validation_runs set ${assignments} where validation_run_id = $${values.length + 1}`,
      [...values, validationTestIds.validationRunId],
    );
  } finally {
    await testDatabase.database.exec('alter table workshop_validation_runs enable trigger user');
  }
}

async function seedFrozenCandidate(candidate: Readonly<{
  envelope: unknown;
  contentHash: string;
  payloadBytes: number;
}>): Promise<void> {
  await tamperOwnerRun(`submission_candidate_envelope = $1::jsonb,
    submission_content_hash = $2,
    submission_payload_bytes = $3`, [
    JSON.stringify(candidate.envelope), candidate.contentHash, candidate.payloadBytes,
  ]);
}

function readOwnerRun() {
  return inTransaction((transaction) => persistence.readRun(transaction, {
    actor, validationRunId: validationTestIds.validationRunId,
  }));
}

async function expireRunDeadline(): Promise<void> {
  // Age the fixture without sleeping or changing the production clock.
  await testDatabase.database.exec('alter table workshop_validation_runs disable trigger user');
  try {
    await testDatabase.database.query(`
      update workshop_validation_runs
      set created_at = statement_timestamp() - interval '4 minutes',
          started_at = case when started_at is not null
            then statement_timestamp() - interval '3 minutes 30 seconds' end,
          deadline_at = statement_timestamp() - interval '1 minute'
      where validation_run_id = $1
    `, [validationTestIds.validationRunId]);
  } finally {
    await testDatabase.database.exec('alter table workshop_validation_runs enable trigger user');
  }
}

const ownerSnapshotEnvelope = encodeValidationSnapshotFixture(createValidStoredValidationSnapshot()).envelope;

/** A one-byte snapshot of the owner's Draft lineage holding the valid snapshot envelope. */
async function seedOwnerSnapshot(seed: Readonly<{
  snapshotId: string;
  revision: number;
  snapshotHash: string;
  daysOld?: number;
}>): Promise<void> {
  await seedWorkshopValidationSnapshot(testDatabase, {
    snapshotId: seed.snapshotId,
    packageRecordId: validationTestIds.packageRecordId,
    workItemId: validationTestIds.workItemId,
    draftId: validationTestIds.draftId,
    revision: seed.revision,
    sourceDraftHash: ownerSnapshotEnvelope.data.sourceDraftHash,
    snapshotHash: seed.snapshotHash,
    contentEnvelope: ownerSnapshotEnvelope,
    payloadBytes: 1,
    createdByProfileId: profileId,
    ...(seed.daysOld === undefined
      ? {}
      : { createdAt: sql`statement_timestamp() - make_interval(days => ${seed.daysOld})` }),
  });
}

/** A queued run of the active ruleset for one owner snapshot. */
async function seedQueuedOwnerRun(validationRunId: string, snapshotId: string): Promise<void> {
  await seedWorkshopValidationRun(testDatabase, {
    validationRunId,
    snapshotId,
    status: 'queued',
    rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
    createdByProfileId: profileId,
  });
}

function validationReconciler() {
  return createWorkshopValidationReconciler({ runDatabaseOperation: testDatabase.execute });
}

async function installActivePrivateAsset(input: Readonly<{
  assetId: string;
  privateObjectId: string;
  uploadIntentId: string;
  clientRequestId: string;
  sha256: string;
}>): Promise<void> {
  await seedReadyPrivateImage(testDatabase.database, {
    ownerProfileId: profileId,
    packageRecordId: validationTestIds.packageRecordId,
    draftId: validationTestIds.draftId,
    uploadIntentId: input.uploadIntentId,
    clientRequestId: input.clientRequestId,
    privateObjectId: input.privateObjectId,
    sha256: input.sha256,
    sourceBytes: 4096,
    normalizedBytes: 4096,
    etag: `etag-${input.assetId}`,
  });
  await testDatabase.database.query(`
    insert into workshop_package_asset_identities (asset_id, package_record_id)
    values ($1, $2)
  `, [input.assetId, validationTestIds.packageRecordId]);
}

beforeEach(async () => {
  persistence = createDrizzleWorkshopValidationPersistence({
    blobEnvironment: 'preview',
    drafts: drizzleDraftAdmission,
  });
  await seedWorkshopAccounts(testDatabase, [{
    profileId,
    publisherId,
    discordSubjectKey: `dsk_v1_${'b'.repeat(64)}`,
    lastKnownUsername: 'snow',
    lastKnownDisplayName: 'Snow',
  }]);
  await inTransaction((transaction) => seedWorkshopModDraft(transaction, {
    packageRecordId: validationTestIds.packageRecordId,
    workItemId: validationTestIds.workItemId,
    draftId: validationTestIds.draftId,
    slug: 'snow',
    ownerProfileId: profileId,
    publisherId,
    revision: 7,
    draft: encodeWorkshopDraft(createValidStoredValidationSnapshot().draft.data),
  }));
});

describe('Drizzle Workshop validation persistence', () => {
  it('leaves terminal report semantics to the verified application codec', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const snapshot = createValidStoredValidationSnapshot();
    const { snapshotHash } = encodeValidationSnapshotFixture(snapshot);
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
    const reportHash = canonicalJsonSha256(reportWithoutFailureCode);
    await expect(testDatabase.database.query(`
      update workshop_validation_runs
      set status = 'failed',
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

    await expect(readOwnerRun()).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_INFRASTRUCTURE_FAILED',
      cause: expect.objectContaining({ name: 'ZodError', issues: expect.any(Array) }),
    });
  });

  it('settles an expired queued run with no execution start', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const reconciler = validationReconciler();
    const [queued] = await reconciler.listUnsettled();
    if (!queued) throw new Error('Expected a queued validation run');

    await expect(reconciler.settleTerminal(queued, 'deadline')).resolves.toBe(false);
    await expireRunDeadline();
    await expect(isValidationWorkflowStartPending(testDatabase.execute, queued.validationRunId))
      .resolves.toBe(false);
    await expect(beginOwnerExecution()).resolves.toMatchObject({ ok: true, value: { kind: 'obsolete' } });
    const [expired] = await reconciler.listUnsettled();
    if (!expired) throw new Error('Expected an expired validation run');
    await expect(reconciler.settleTerminal(expired, 'deadline')).resolves.toBe(true);
    await expect(reconciler.settleTerminal(expired, 'deadline')).resolves.toBe(false);
    await expect(readOwnerRun()).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'failed',
        startedAt: null,
        report: { failure: { code: 'workflow_start_failed' } },
      },
    });
  });

  it('rejects a Workflow start failure after execution has begun', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const started = await beginOwnerExecution();
    if (!started.ok || started.value.kind !== 'active') {
      throw new Error('Expected active validation run');
    }
    const execution = started.value.value;
    const report = validationExecutionReportDataSchemaV1.parse({
      validationRunId: execution.validationRunId,
      snapshotId: execution.snapshotId,
      draftId: execution.snapshot.draftId,
      revision: execution.snapshot.revision,
      sourceDraftHash: execution.snapshot.sourceDraftHash,
      snapshotHash: execution.snapshotHash,
      catalogHash: execution.snapshot.catalogHash,
      rulesetVersion: execution.rulesetVersion,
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
        execution,
        report,
      },
    ))).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_INFRASTRUCTURE_FAILED',
    });
    await expect(readOwnerRun()).resolves.toMatchObject({
      ok: true,
      value: { status: 'running', startedAt: expect.any(Date) },
    });
  });

  it('fails closed when a start-failure report has an execution start time', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const reconciler = validationReconciler();
    const [queued] = await reconciler.listUnsettled();
    if (!queued) throw new Error('Expected a queued validation run');
    await expect(reconciler.settleTerminal(queued, 'workflow_terminal')).resolves.toBe(true);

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

    await expect(readOwnerRun()).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_INFRASTRUCTURE_FAILED',
      cause: expect.objectContaining({
        reason: 'failure_start_mismatch',
        validationRunId: validationTestIds.validationRunId,
        snapshotId: validationTestIds.snapshotId,
      }),
    });
  });

  it('fences reconciliation and a late execution against each other', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const reconciler = validationReconciler();
    const [queued] = await reconciler.listUnsettled();
    if (!queued) throw new Error('Expected a queued validation run');
    await expect(isValidationWorkflowStartPending(testDatabase.execute, queued.validationRunId))
      .resolves.toBe(true);
    const started = await beginOwnerExecution();
    if (!started.ok || started.value.kind !== 'active') throw new Error('Expected active execution');
    const execution = started.value.value;
    await expect(isValidationWorkflowStartPending(testDatabase.execute, queued.validationRunId))
      .resolves.toBe(false);
    await expect(reconciler.settleTerminal(queued, 'workflow_terminal')).resolves.toBe(false);

    const [running] = await reconciler.listUnsettled();
    if (!running) throw new Error('Expected a running validation run');
    await expect(reconciler.settleTerminal(running, 'workflow_terminal')).resolves.toBe(true);
    await expect(reconciler.settleTerminal(running, 'workflow_terminal')).resolves.toBe(false);

    // An execution that outlived its settlement reads the recorded result.
    const { report } = await executePassingExecution(execution);
    await expect(inTransaction((transaction) => persistence.finalizeRun(transaction, {
      execution,
      report,
    }))).resolves.toMatchObject({ ok: true, value: { status: 'failed' } });
    await expect(beginOwnerExecution()).resolves.toMatchObject({
      ok: true,
      value: { kind: 'settled', run: { status: 'failed' } },
    });
    await expect(readOwnerRun()).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'failed',
        startedAt: expect.any(Date),
        report: { failure: { code: 'rule_execution_failed' } },
      },
    });
  });

  it('rejects a passing report after the database deadline and settles the current execution', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const started = await beginOwnerExecution();
    if (!started.ok || started.value.kind !== 'active') throw new Error('Expected active execution');
    const execution = started.value.value;
    const { report } = await executePassingExecution(execution);

    await expireRunDeadline();
    await expect(inTransaction((transaction) => persistence.finalizeRun(transaction, {
      execution,
      report,
    }))).resolves.toMatchObject({ ok: false });
    const reconciler = validationReconciler();
    const [overdue] = await reconciler.listUnsettled();
    if (!overdue) throw new Error('Expected an overdue validation run');
    await expect(reconciler.settleTerminal(overdue, 'deadline')).resolves.toBe(true);
    await expect(readOwnerRun()).resolves.toMatchObject({
      ok: true,
      value: { status: 'failed', report: { failure: { code: 'rule_execution_timed_out' } } },
    });
  });

  it('cleans one fixed retention batch for a large history and then retries', async () => {
    for (let index = 0; index < 100; index += 1) {
      await seedOwnerSnapshot({
        snapshotId: `01890d57-02d8-7cc1-98a1-${(0x3000 + index)
          .toString(16)
          .padStart(12, '0')}`,
        revision: 7,
        snapshotHash: index.toString(16).padStart(64, '0'),
        daysOld: 8,
      });
    }

    await expect(inTransaction((transaction) => (
      admitOwnerPreparation(transaction)
    ))).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED',
    });
    const retained = await testDatabase.database.query<{
      snapshots: number;
    }>(`
      select count(*)::int as snapshots from workshop_validation_snapshots
    `);
    expect(retained.rows).toEqual([{
      snapshots: 84,
    }]);
  });

  it('prunes an expired snapshot only while no run still needs it', async () => {
    const snapshotIds = ['01890d57-02d8-7cc1-98a1-000000005000', '01890d57-02d8-7cc1-98a1-000000005001'];
    for (const [index, snapshotId] of snapshotIds.entries()) {
      await seedOwnerSnapshot({
        snapshotId,
        revision: 6,
        snapshotHash: index.toString(16).padStart(64, '0'),
        daysOld: 8,
      });
    }
    await seedQueuedOwnerRun('01890d57-02d8-7cc1-98a1-000000005100', snapshotIds[0]!);

    await inTransaction((transaction) => admitOwnerPreparation(transaction));
    const retained = await testDatabase.database.query<{ snapshot_id: string }>(
      'select snapshot_id from workshop_validation_snapshots',
    );
    expect(retained.rows).toEqual([{ snapshot_id: snapshotIds[0] }]);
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
    expect(runQueries.filter(({ query }) => /^select\b/iu.test(query)).length).toBeLessThanOrEqual(2);

    // Reuse scans up to the retained-snapshot limit before it answers, so its
    // catalog comparison must read one scalar per candidate, not one envelope.
    const reuseQueries: QueryLogEntry[] = [];
    await inLoggedTransaction(
      testDatabase.database,
      reuseQueries,
      (transaction) => admitOwnerPreparation(transaction),
    );
    expectValidationSnapshotEnvelopesAreProjected(reuseQueries);

    // PostgreSQL detoasts the whole envelope again for each reference to it.
    for (const { query } of [...runQueries, ...reuseQueries]) {
      expect(query.match(/"content_envelope"/gu)?.length ?? 0, query).toBeLessThanOrEqual(1);
    }
  });

  it('passes over a reusable run whose snapshot body is not an object', async () => {
    await prepareOwnerRun();
    await testDatabase.database.exec('alter table workshop_validation_snapshots disable trigger user');
    try {
      await testDatabase.database.query(
        `update workshop_validation_snapshots set content_envelope = '{"schemaVersion": 4, "data": "torn"}'`,
      );
    } finally {
      await testDatabase.database.exec('alter table workshop_validation_snapshots enable trigger user');
    }

    await expect(inTransaction((transaction) => admitOwnerPreparation(transaction)))
      .resolves.toMatchObject({ ok: true, value: { kind: 'admitted' } });
  });

  it('reuses the exact run before the full retention gate', async () => {
    const first = await prepareOwnerRun();
    const seededSnapshots = Array.from({ length: 31 }, (_, index) => ({
      snapshotId: `01890d57-02d8-7cc1-98a1-${(0x4000 + index)
        .toString(16)
        .padStart(12, '0')}`,
      snapshotHash: index.toString(16).padStart(64, '0'),
      revision: 8 + index,
    }));
    await testDatabase.database.exec(`
      alter table workshop_validation_snapshots disable trigger user;
    `);
    try {
      for (const seeded of seededSnapshots) await seedOwnerSnapshot(seeded);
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
      await seedQueuedOwnerRun('01890d57-02d8-7cc1-98a1-123456789b20', activeSnapshot.snapshotId);
    } finally {
      await testDatabase.database.exec(`
        alter table workshop_validation_runs enable trigger user;
      `);
    }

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
      runs: number;
      snapshots: number;
    }>(`
      select
        (select count(*)::int from workshop_validation_runs) as runs,
        (select count(*)::int from workshop_validation_snapshots) as snapshots
    `);
    expect(counts.rows).toEqual([{
      runs: 2,
      snapshots: 32,
    }]);
  });

  it('verifies Draft wire integrity before freezing its current projection', async () => {
    const extendedEnvelope = {
      ...authoringDraftCodec.encode(createValidStoredValidationSnapshot().draft.data),
      envelopeExtension: true,
      data: {
        ...createValidValidationDraft(),
        dataExtension: true,
      },
    };
    const encoded = canonicalJsonIdentity(extendedEnvelope);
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
      cause: expect.objectContaining({ code: 'PAYLOAD_BYTES_MISMATCH' }),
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

    const started = await beginOwnerExecution();
    if (!started.ok || started.value.kind !== 'active') {
      throw new Error('Expected active validation run');
    }
    expect(started.value.value.snapshot.sourceDraftHash).toBe(encoded.sha256);
    expect(started.value.value.snapshot.draft).toEqual(
      authoringDraftCodec.encode(createValidStoredValidationSnapshot().draft.data),
    );
  });

  it('stores only Snapshot outer format and leaves nested semantics to its codec', async () => {
    const encoded = encodeValidationSnapshotFixture(createValidStoredValidationSnapshot());
    const envelope = structuredClone(encoded.envelope) as {
      schemaVersion: number;
      data: {
        trustedCatalog: { schemaVersion: number };
        catalogHash: string;
      };
    };
    envelope.data.trustedCatalog.schemaVersion = 3;
    envelope.data.catalogHash = canonicalJsonIdentity(
      envelope.data.trustedCatalog,
    ).sha256;
    const identity = canonicalJsonIdentity(envelope);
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
    await expect(inTransaction((transaction) => persistence.beginExecution(
      transaction,
      validationRunId,
    ))).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_INFRASTRUCTURE_FAILED',
      cause: expect.objectContaining({ name: 'ZodError', issues: expect.any(Array) }),
    });
  });

  it('preserves a verified report wire hash while normalizing additive fields', async () => {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const started = await beginOwnerExecution();
    if (!started.ok || started.value.kind !== 'active') {
      throw new Error('Expected active validation run');
    }
    const execution = started.value.value;
    const { report } = await executePassingExecution(execution);
    await expect(inTransaction((transaction) => persistence.finalizeRun(
      transaction,
      {
        execution,
        report,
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
    const extendedIdentity = canonicalJsonIdentity(extendedEnvelope);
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

    await expect(readOwnerRun()).resolves.toEqual({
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
    const mismatchedSummary = await readOwnerRun();
    expect(mismatchedSummary).toMatchObject({
      ok: false,
      code: 'VALIDATION_INFRASTRUCTURE_FAILED',
      cause: {
        reason: 'summary_count_mismatch',
        validationRunId: validationTestIds.validationRunId,
        snapshotId: validationTestIds.snapshotId,
      },
    });
    if (mismatchedSummary.ok) throw new Error('Expected mismatched summary');
    expect(() => unwrapValidationPersistenceResult(mismatchedSummary)).toThrow(
      expect.objectContaining({ cause: mismatchedSummary.cause }),
    );

    await testDatabase.database.exec(`
      alter table workshop_validation_runs disable trigger user;
      update workshop_validation_runs set report_hash = '${'0'.repeat(64)}'
      where validation_run_id = '${validationTestIds.validationRunId}';
      alter table workshop_validation_runs enable trigger user;
    `);
    for (const read of [readOwnerRun, prepareOwnerRun, beginOwnerExecution]) {
      const result = await read();
      expect(result).toMatchObject({
        ok: false, code: 'VALIDATION_INFRASTRUCTURE_FAILED',
        cause: { code: 'REPORT_HASH_MISMATCH' },
      });
      if (result.ok) throw new Error('Expected unreadable persisted report');
      expect(() => unwrapValidationPersistenceResult(result)).toThrow(
        expect.objectContaining({ cause: result.cause }),
      );
    }
  });

  it('promotes the frozen terminal candidate exactly once', async () => {
    const prepared = await prepareOwnerRun();
    expect(prepared).toMatchObject({
      ok: true,
      value: {
        validationRunId: validationTestIds.validationRunId,
        created: true,
        run: { status: 'queued' },
      },
    });

    const started = await beginOwnerExecution();
    expect(started.ok && started.value.kind).toBe('active');
    if (!started.ok || started.value.kind !== 'active') return;
    const execution = started.value.value;

    const { report, candidate } = await executePassingExecution(execution);

    const queries: QueryLogEntry[] = [];
    const finalized = await inLoggedTransaction(testDatabase.database, queries, transaction => (
      persistence.finalizeRun(transaction, { execution, report })
    ));
    expect(finalized.ok && finalized.value?.status).toBe('completed');
    // Finalization fences the run and its snapshot, then returns the committed result directly.
    expect(queries.filter(({ query }) => /^select\b/iu.test(query)).length).toBeLessThanOrEqual(2);
    expect(queries.some(({ query }) => /returning .*"report_envelope"/isu.test(query))).toBe(false);

    const submitted = await promoteOwnerRun(7);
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

  it('promotes a v4 candidate with the hash its entry-content v2 writer recorded', async () => {
    await prepareOwnerRun();
    const started = await beginOwnerExecution();
    if (!started.ok || started.value.kind !== 'active') throw new Error('Expected active execution');
    const execution = started.value.value;
    const { report, candidate } = await executePassingExecution(execution);
    await inTransaction(transaction => persistence.finalizeRun(transaction, { execution, report }));

    // An entry-content 2 writer recorded its additions without an operation.
    const envelope = {
      schemaVersion: 4,
      data: { ...candidate.data, contentVersion: 2, entries: lowerWorkshopEntryOperations(candidate.data.entries, 2) },
    };
    const { sha256, canonicalJson } = canonicalJsonIdentity(envelope);
    await seedFrozenCandidate({ envelope, contentHash: sha256, payloadBytes: Buffer.byteLength(canonicalJson) });

    await expect(promoteOwnerRun(7)).resolves.toMatchObject({
      ok: true,
      value: { submission: { contentHash: sha256 } },
    });
  });

  it('scans submission candidates by identity and reads only the chosen run in full', async () => {
    const catalog = catalogPort();
    const prepared = await prepareOwnerRun();
    expect(prepared).toMatchObject({
      ok: true,
      value: {
        validationRunId: validationTestIds.validationRunId,
        created: true,
        run: { status: 'queued' },
      },
    });

    const started = await beginOwnerExecution();
    expect(started.ok && started.value.kind).toBe('active');
    if (!started.ok || started.value.kind !== 'active') return;
    const execution = started.value.value;

    const { report } = await executePassingExecution(execution);

    const finalized = await inTransaction((transaction) => persistence.finalizeRun(
      transaction,
      {
        execution,
        report,
      },
    ));
    expect(finalized.ok && finalized.value?.status).toBe('completed');

    const queries: QueryLogEntry[] = [];
    const loaded = await inLoggedTransaction(testDatabase.database, queries, async (transaction) => {
      const begun = await persistence.beginSubmission(transaction, {
        actor,
        draftId: validationTestIds.draftId,
        expectedRevision: 7,
      });
      if (!begun.ok || begun.value.kind !== 'locked') return begun;
      const currentCatalog = await catalog.readCurrent(transaction);
      return persistence.loadSubmissionCandidate(transaction, {
        target: begun.value.target,
        catalogHash: currentCatalog.catalogHash,
        registry: activeWorkshopValidationRuleset,
      });
    });
    expect(loaded).toMatchObject({ ok: true, value: { validationRunId: validationTestIds.validationRunId } });
    // Only the chosen run is read in full; the scan reads identity scalars.
    const fullReads = queries.filter(({ query }) => (
      query.includes('"report_envelope"') || query.includes('"submission_candidate_envelope"')
    ));
    expect(fullReads.length).toBeGreaterThan(0);
    for (const { query } of fullReads) {
      expect(query).toMatch(/"validation_run_id" = \$\d+/u);
    }
  });

  describe('submission candidates among several runs', () => {
    async function completeRun(
      ids: Readonly<{ snapshotId: string; validationRunId: string }>,
      catalogData = createValidTrustedCatalog(),
    ): Promise<void> {
      const prepared = await inTransaction(async (transaction) => admitAndPrepareRun(transaction, {
        actor,
        draftId: validationTestIds.draftId,
        expectedRevision: 7,
        ...ids,
        catalog: await createStaticWorkshopValidationCatalogPort<WorkshopDatabaseTransaction>(catalogData)
          .readCurrent(transaction),
        rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
      }));
      expect(prepared).toMatchObject({ ok: true, value: { validationRunId: ids.validationRunId, created: true } });
      const started = await inTransaction((transaction) => persistence.beginExecution(
        transaction,
        ids.validationRunId,
      ));
      if (!started.ok || started.value.kind !== 'active') throw new Error('Expected active execution');
      const execution = started.value.value;
      const { report } = await executePassingExecution(execution);
      const finalized = await inTransaction((transaction) => persistence.finalizeRun(transaction, {
        execution,
        report,
      }));
      expect(finalized.ok && finalized.value?.status).toBe('completed');
    }

    function loadCandidate(queries: QueryLogEntry[] = []) {
      return inLoggedTransaction(testDatabase.database, queries, async (transaction) => {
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
    }

    it('chooses the newer run on the current catalog over an older one on another catalog', async () => {
      const otherCatalog = createValidTrustedCatalog();
      otherCatalog.cardManifests[0]!.cardManifestHash = `sha256:${'d'.repeat(64)}`;
      const olderRunId = '01890d57-02d8-7cc1-98a1-123456789b30';
      await completeRun({ snapshotId: '01890d57-02d8-7cc1-98a1-123456789b31', validationRunId: olderRunId }, otherCatalog);
      await completeRun({
        snapshotId: validationTestIds.snapshotId,
        validationRunId: validationTestIds.validationRunId,
      });
      const runs = await testDatabase.database.query<{ validation_run_id: string }>(
        'select validation_run_id from workshop_validation_runs order by created_at desc',
      );
      expect(runs.rows.map((row) => row.validation_run_id)).toEqual([validationTestIds.validationRunId, olderRunId]);

      const queries: QueryLogEntry[] = [];
      await expect(loadCandidate(queries)).resolves.toMatchObject({
        ok: true,
        value: { validationRunId: validationTestIds.validationRunId },
      });
      const fullReads = queries.filter(({ query }) => query.includes('"report_envelope"'));
      expect(fullReads.length).toBeGreaterThan(0);
      for (const { params } of fullReads) {
        expect(params).toContain(validationTestIds.validationRunId);
        expect(params).not.toContain(olderRunId);
      }
    });

    it('passes over a newer run on another catalog', async () => {
      await completeRun({
        snapshotId: validationTestIds.snapshotId,
        validationRunId: validationTestIds.validationRunId,
      });
      const otherCatalog = createValidTrustedCatalog();
      otherCatalog.cardManifests[0]!.cardManifestHash = `sha256:${'d'.repeat(64)}`;
      await completeRun({
        snapshotId: '01890d57-02d8-7cc1-98a1-123456789b31',
        validationRunId: '01890d57-02d8-7cc1-98a1-123456789b30',
      }, otherCatalog);

      await expect(loadCandidate()).resolves.toMatchObject({
        ok: true,
        value: { validationRunId: validationTestIds.validationRunId },
      });
    });

    it('answers stale when the newest run on the current catalog has not completed', async () => {
      await completeRun({
        snapshotId: validationTestIds.snapshotId,
        validationRunId: validationTestIds.validationRunId,
      });
      // A second snapshot of the same lineage and catalog, with a queued run
      // created after the completed one.
      const newerSnapshotId = '01890d57-02d8-7cc1-98a1-123456789b32';
      await testDatabase.database.exec(`
        alter table workshop_validation_snapshots disable trigger user;
        alter table workshop_validation_runs disable trigger user;
      `);
      try {
        await seedOwnerSnapshot({ snapshotId: newerSnapshotId, revision: 7, snapshotHash: 'e'.repeat(64) });
        await seedQueuedOwnerRun('01890d57-02d8-7cc1-98a1-123456789b33', newerSnapshotId);
      } finally {
        await testDatabase.database.exec(`
          alter table workshop_validation_snapshots enable trigger user;
          alter table workshop_validation_runs enable trigger user;
        `);
      }

      await expect(loadCandidate()).resolves.toMatchObject({ ok: false, code: 'VALIDATION_RUN_STALE' });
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
        snapshotId: '01890d57-02d8-7cc1-98a1-123456789aaf',
        validationRunId: '01890d57-02d8-7cc1-98a1-123456789ab0',
        catalog,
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
    const started = await beginOwnerExecution();
    if (!started.ok || started.value.kind !== 'active') throw new Error('Expected active execution');
    const execution = started.value.value;
    const blockedRule = activeWorkshopValidationRuleset.rules[0]!.definition;
    const report = validationExecutionReportDataSchemaV1.parse({
      validationRunId: execution.validationRunId,
      snapshotId: execution.snapshotId,
      draftId: execution.snapshot.draftId,
      revision: execution.snapshot.revision,
      sourceDraftHash: execution.snapshot.sourceDraftHash,
      snapshotHash: execution.snapshotHash,
      catalogHash: execution.snapshot.catalogHash,
      rulesetVersion: execution.rulesetVersion,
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
      execution,
      report,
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
    const started = await beginOwnerExecution();
    if (!started.ok || started.value.kind !== 'active') throw new Error('Expected active execution');
    const execution = started.value.value;
    const failedReport = validationExecutionReportDataSchemaV1.parse({
      validationRunId: execution.validationRunId,
      snapshotId: execution.snapshotId,
      draftId: execution.snapshot.draftId,
      revision: execution.snapshot.revision,
      sourceDraftHash: execution.snapshot.sourceDraftHash,
      snapshotHash: execution.snapshotHash,
      catalogHash: execution.snapshot.catalogHash,
      rulesetVersion: execution.rulesetVersion,
      status: 'failed',
      failure: {
        code: 'rule_execution_failed',
        message: 'The test runner failed safely.',
        retryable: true,
      },
    });
    await expect(inTransaction((transaction) => persistence.finalizeRun(transaction, {
      execution,
      report: failedReport,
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
        rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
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

  async function beginPassingOwnerExecution() {
    await expect(prepareOwnerRun()).resolves.toMatchObject({ ok: true });
    const started = await beginOwnerExecution();
    if (!started.ok || started.value.kind !== 'active') throw new Error('Expected active execution');
    const execution = started.value.value;
    return { execution, ...await executePassingExecution(execution) };
  }

  it('resumes the running execution for a retried step of its own Workflow', async () => {
    const { execution } = await beginPassingOwnerExecution();

    await expect(beginOwnerExecution()).resolves.toMatchObject({
      ok: true,
      value: { kind: 'active', value: { validationRunId: execution.validationRunId } },
    });
  });

  it('refuses a report whose snapshot hash differs and keeps the run open for its own report', async () => {
    const { execution, report } = await beginPassingOwnerExecution();
    const mismatchedReport = validationExecutionReportDataSchemaV1.parse({
      ...report,
      snapshotHash: '0'.repeat(64),
    });
    const finalize = (finalReport: typeof report) => inTransaction((transaction) => (
      persistence.finalizeRun(transaction, { execution, report: finalReport })
    ));

    await expect(finalize(mismatchedReport))
      .resolves.toEqual({ ok: false, code: 'VALIDATION_INFRASTRUCTURE_FAILED' });
    await expect(finalize(report))
      .resolves.toMatchObject({ ok: true, value: { status: 'completed' } });
  });

  type PassingCandidate = Awaited<ReturnType<typeof executePassingExecution>>['candidate'];
  type PassingReport = Awaited<ReturnType<typeof executePassingExecution>>['report'];

  it.each<[string, (candidate: PassingCandidate) => Parameters<typeof seedFrozenCandidate>[0]]>([
    ['content drifted from the validated content', (candidate) => {
      const driftedEnvelope = submissionContentCodec.encode({
        ...candidate.data,
        readme: candidate.data.readme === null
          ? 'Unvalidated content'
          : `${candidate.data.readme}\nUnvalidated content`,
      });
      const driftedIdentity = canonicalJsonIdentity(driftedEnvelope);
      return {
        envelope: driftedEnvelope,
        contentHash: driftedIdentity.sha256,
        payloadBytes: new TextEncoder().encode(driftedIdentity.canonicalJson).byteLength,
      };
    }],
    ['an envelope outside its schema', (candidate) => {
      const invalidEnvelope = { ...candidate.envelope, unexpected: true };
      const invalidEnvelopeIdentity = canonicalJsonIdentity(invalidEnvelope);
      return {
        envelope: invalidEnvelope,
        contentHash: invalidEnvelopeIdentity.sha256,
        payloadBytes: Buffer.byteLength(invalidEnvelopeIdentity.canonicalJson, 'utf8'),
      };
    }],
    ['a content hash that does not match its envelope', (candidate) => ({
      ...candidate, contentHash: '0'.repeat(64),
    })],
    ['a payload size that does not match its envelope', (candidate) => ({
      ...candidate, payloadBytes: candidate.payloadBytes + 1,
    })],
  ])('refuses a frozen submission candidate with %s', async (_case, tamper) => {
    const { execution, report, candidate } = await beginPassingOwnerExecution();
    await expect(inTransaction((transaction) => persistence.finalizeRun(transaction, {
      execution,
      report,
    }))).resolves.toMatchObject({ ok: true, value: { status: 'completed' } });
    await seedFrozenCandidate(tamper(candidate));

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
      cause: expect.any(Error),
    });
  });

  it.each<[string, (report: PassingReport) => PassingReport]>([
    ['another run', (report) => ({ ...report, validationRunId: submissionId })],
    ['another snapshot hash', (report) => ({ ...report, snapshotHash: '0'.repeat(64) })],
    ['another ruleset', (report) => ({ ...report, rulesetVersion: `${report.rulesetVersion}-other` })],
  ])('refuses to submit a stored passing report of %s', async (_case, tamper) => {
    const { execution, report } = await beginPassingOwnerExecution();
    await expect(inTransaction((transaction) => persistence.finalizeRun(transaction, { execution, report })))
      .resolves.toMatchObject({ ok: true, value: { status: 'completed' } });
    const stored = encodeValidationExecutionReport(validationExecutionReportDataSchemaV1.parse(tamper(report)));
    await tamperOwnerRun('report_envelope = $1::jsonb, report_hash = $2', [
      JSON.stringify(stored.envelope), stored.reportHash,
    ]);

    await expect(promoteOwnerRun(7)).resolves.toEqual({ ok: false, code: 'VALIDATION_INFRASTRUCTURE_FAILED' });
  });

  it('refuses to submit a stored passing report whose counts differ from its run', async () => {
    const { execution, report } = await beginPassingOwnerExecution();
    await expect(inTransaction((transaction) => persistence.finalizeRun(transaction, { execution, report })))
      .resolves.toMatchObject({ ok: true, value: { status: 'completed' } });
    await tamperOwnerRun('warning_count = warning_count + 1', []);

    await expect(promoteOwnerRun(7)).resolves.toEqual({ ok: false, code: 'VALIDATION_INFRASTRUCTURE_FAILED' });
  });

  describe('draft-private assets through submission', () => {
    const usedAssetKey = `asset_${usedAssetId}`;
    const unusedAssetKey = `asset_${unusedAssetId}`;

    /**
     * Revision 8 of the Draft references two ready private images, of which
     * only the README uses `usedAssetKey`. Triggers stay off while the
     * fixture installs the attached state directly.
     */
    async function seedDraftWithPrivateAssets(second: 'unused' | 'cover' = 'unused') {
      await installActivePrivateAsset({
        assetId: usedAssetId,
        privateObjectId: usedObjectId,
        uploadIntentId: usedIntentId,
        clientRequestId: usedClientRequestId,
        sha256: 'f'.repeat(64),
      });
      await installActivePrivateAsset({
        assetId: unusedAssetId,
        privateObjectId: unusedObjectId,
        uploadIntentId: unusedIntentId,
        clientRequestId: unusedClientRequestId,
        sha256: 'e'.repeat(64),
      });
      const draft = authoringDraftDataSchema.parse({
        ...createValidValidationDraft(),
        readme: second === 'cover'
          ? '![Snow](assets/snow.webp) ![Cover](assets/cover.webp)'
          : '![Snow](assets/snow.webp)',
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
            label: second === 'cover' ? 'Cover' : 'Unused',
            path: second === 'cover' ? WORKSHOP_DYMOD_COVER_ASSET_PATH : 'assets/unused.webp',
            blobId: `sha256:${'e'.repeat(64)}`,
            source: {
              kind: 'draft_private',
              privateObjectId: unusedObjectId,
              blobId: `sha256:${'e'.repeat(64)}`,
            },
          },
        },
      });
      const encodedDraft = encodeWorkshopDraft(draft);
      await testDatabase.database.exec(`
        alter table workshop_authoring_drafts disable trigger user;
      `);
      try {
        await inTransaction(async (transaction) => {
          await transaction.update(workshopAuthoringDrafts).set({
            revision: 8,
            contentEnvelope: encodedDraft.envelope,
            contentHash: encodedDraft.contentHash,
            payloadBytes: encodedDraft.payloadBytes,
            baseContentHash: encodedDraft.contentHash,
            basePayloadBytes: encodedDraft.payloadBytes,
            updatedAt: new Date(),
          }).where(eq(workshopAuthoringDrafts.draftId, validationTestIds.draftId));
          await transaction.update(workshopUnpublishedQuotaAllocations).set({
            contentBytes: encodedDraft.payloadBytes,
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
      return { draftPayloadBytes: encodedDraft.payloadBytes };
    }

    /** Validates revision 8 in Preview and records its passing candidate. */
    async function finalizePrivateAssetRun(second: 'unused' | 'cover' = 'unused') {
      const { draftPayloadBytes } = await seedDraftWithPrivateAssets(second);
      const prepared = await prepareOwnerRun(8);
      if (!prepared.ok) throw new Error(`Expected a prepared run, got ${prepared.code}`);
      const started = await beginOwnerExecution();
      if (!started.ok || started.value.kind !== 'active') throw new Error('Expected active execution');
      const execution = started.value.value;
      const { report, candidate } = await executePassingExecution(execution);
      await inTransaction((transaction) => persistence.finalizeRun(transaction, {
        execution,
        report,
      }));
      return { draftPayloadBytes, candidate };
    }

    /** Leaves exactly one byte too few of the unpublished-content quota for promotion. */
    async function seedQuotaFillerPackage(candidatePayloadBytes: number): Promise<void> {
      await inTransaction((transaction) => seedWorkshopModDraft(transaction, {
        packageRecordId: quotaFillerPackageRecordId,
        workItemId: quotaFillerWorkItemId,
        draftId: quotaFillerDraftId,
        slug: 'quota_filler',
        ownerProfileId: profileId,
        publisherId,
        draft: encodeQuotaFillerDraft(
          WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES - candidatePayloadBytes + 1,
        ),
      }));
    }

    /** A promotion refused over quota, after which the filler package is deleted. */
    async function refusePromotionOverQuotaThenFreeQuota(second: 'unused' | 'cover' = 'unused') {
      const run = await finalizePrivateAssetRun(second);
      await seedQuotaFillerPackage(run.candidate.payloadBytes);
      const refused = await promoteOwnerRun(8);
      if (refused.ok) throw new Error('Expected the over-quota promotion to be refused');
      await inTransaction(async (transaction) => {
        await transaction.delete(workshopPackages).where(eq(
          workshopPackages.packageRecordId,
          quotaFillerPackageRecordId,
        ));
      });
      return run;
    }

    async function promotePrivateAssetRun(second: 'unused' | 'cover' = 'unused') {
      const run = await refusePromotionOverQuotaThenFreeQuota(second);
      const submitted = await promoteOwnerRun(8);
      if (!submitted.ok) throw new Error(`Expected promotion, got ${submitted.code}`);
      return run;
    }

    function readPrivateImageState() {
      return inTransaction(async (transaction) => ({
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
    }

    function readDraftAssetPreview(previewActor: WorkshopActor) {
      return inTransaction((transaction) => (
        createDrizzleWorkshopImagePreviewPersistence().getDraftAssetPreviewDescriptor(transaction, {
          actor: previewActor,
          environment: 'preview',
          draftId: validationTestIds.draftId,
          assetId: usedAssetKey,
        })
      ));
    }

    it('refuses to bind a Preview private asset to a Production validation run', async () => {
      await seedDraftWithPrivateAssets();
      const productionPersistence = createDrizzleWorkshopValidationPersistence({
        blobEnvironment: 'production',
        drafts: drizzleDraftAdmission,
      });

      await expect(prepareOwnerRun(8, productionPersistence)).resolves.toEqual({
        ok: false,
        code: 'SOURCE_BINDING_INVALID',
      });
    });

    it('carries only the asset the content uses into the submission candidate', async () => {
      await seedDraftWithPrivateAssets();
      await expect(prepareOwnerRun(8)).resolves.toMatchObject({ ok: true });
      const started = await beginOwnerExecution();
      if (!started.ok || started.value.kind !== 'active') throw new Error('Expected active execution');

      const { candidate } = await executePassingExecution(started.value.value);

      expect(candidate.assetIds).toEqual([usedAssetKey]);
    });

    it('refuses a promotion that would exceed the unpublished-content quota without freezing the Draft', async () => {
      const { draftPayloadBytes, candidate } = await finalizePrivateAssetRun();
      // Promotion grows the charged content, so the filler leaves too little room.
      expect(candidate.payloadBytes - draftPayloadBytes).toBeGreaterThan(0);
      await seedQuotaFillerPackage(candidate.payloadBytes);

      await expect(promoteOwnerRun(8)).resolves.toEqual({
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
    });

    it('promotes the candidate once quota frees after a refused promotion', async () => {
      await refusePromotionOverQuotaThenFreeQuota();

      await expect(promoteOwnerRun(8)).resolves.toMatchObject({
        ok: true,
        value: {
          submission: { changed: true },
          cleanupOutboxIds: [expect.any(String)],
        },
      });
    });

    it('moves only the used asset reference from the Draft to the submission', async () => {
      await promotePrivateAssetRun();

      const state = await readPrivateImageState();

      expect(state.draftReferences).toHaveLength(0);
      expect(state.submissionReferences).toHaveLength(1);
      expect(state.submissionReferences[0]?.assetId).toBe(usedAssetId);
    });

    it('keeps the submitted private image active and charged to its author', async () => {
      const { candidate } = await promotePrivateAssetRun();

      const state = await readPrivateImageState();

      expect(state.objects[0]).toMatchObject({
        privateObjectId: usedObjectId,
        state: 'active',
        referenceCount: 1,
        mutableReferenceCount: 0,
        quotaReleasedAt: null,
        unreferencedAt: null,
      });
      expect(state.usage.unpublishedContentBytes).toBe(candidate.payloadBytes);
      expect(state.usage.unpublishedPrivateBlobBytes).toBe(8192);
    });

    it('queues the unused private image for asset GC', async () => {
      await promotePrivateAssetRun();

      const state = await readPrivateImageState();

      expect(state.cleanupOutbox).toEqual([{
        topic: 'asset_gc',
        aggregateId: unusedObjectId,
      }]);
      expect(state.objects).toHaveLength(2);
      expect(state.objects[1]).toMatchObject({
        privateObjectId: unusedObjectId,
        state: 'pending_delete',
        referenceCount: 0,
        mutableReferenceCount: 0,
        quotaReleasedAt: null,
        unreferencedAt: expect.any(Date),
      });
    });

    it('keeps the submitted private image previewable by its author', async () => {
      await promotePrivateAssetRun();

      await expect(readDraftAssetPreview(actor)).resolves.toMatchObject({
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
    });

    function readFrozenPage(section: 'basic' | 'entries' | 'readme' | 'assets') {
      return inTransaction((transaction) => readAuthoringEditorPageBundle(
        transaction,
        actor,
        validationTestIds.draftId,
        { section },
        { validationCatalog: catalogPort() },
      ));
    }

    // #1211: promotion queues the unused image for cleanup while the frozen Draft still lists it.
    it.each(['entries', 'readme', 'assets'] as const)(
      'reopens the %s page read-only with only the submitted image',
      async (section) => {
        await promotePrivateAssetRun();

        await expect(readFrozenPage(section)).resolves.toMatchObject({
          section,
          editable: false,
          assets: { assets: [{ assetId: usedAssetKey, source: 'draft_private' }] },
        });
      },
    );

    // #1218: read-only Basic information resolves only the cover.
    it('reopens the basic page read-only without a cover image', async () => {
      await promotePrivateAssetRun();

      await expect(readFrozenPage('basic')).resolves.toMatchObject({
        section: 'basic',
        editable: false,
        assets: { assets: [] },
      });
    });

    it('reopens the basic page read-only with only the cover beside another submitted image', async () => {
      await promotePrivateAssetRun('cover');

      await expect(readFrozenPage('basic')).resolves.toMatchObject({
        section: 'basic',
        editable: false,
        assets: { assets: [{ assetId: unusedAssetKey, path: WORKSHOP_DYMOD_COVER_ASSET_PATH }] },
      });
      const library = await readFrozenPage('assets');
      expect(library?.assets?.assets.map(({ assetId }) => assetId).sort())
        .toEqual([usedAssetKey, unusedAssetKey].sort());
    });

    it('counts only the submitted image in the frozen editor shell', async () => {
      await promotePrivateAssetRun();

      await expect(inTransaction((transaction) => readAuthoringEditorShell(
        transaction,
        actor,
        validationTestIds.draftId,
        { validationCatalog: catalogPort() },
      ))).resolves.toMatchObject({
        draft: { frozen: true },
        contentSummary: { assetCount: 1 },
      });
    });

    it('hides the submitted private image preview from another publisher', async () => {
      await promotePrivateAssetRun();

      await expect(readDraftAssetPreview(otherActor)).resolves.toEqual({
        ok: false,
        code: 'ASSET_NOT_FOUND',
      });
    });
  });
});
