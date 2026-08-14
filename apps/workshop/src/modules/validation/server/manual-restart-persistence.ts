import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import { v7 as uuidV7 } from 'uuid';

import {
  hasWorkshopReviewCapability,
  workshopActorSchema,
  type WorkshopActor,
} from '@/modules/identity/domain';
import { compareBinaryText } from '@/modules/resolution/domain';
import {
  validationExecutionReportCodec,
  validationExecutionReportDataSchemaV1,
  WorkshopValidationError,
  workshopValidationRestartDataSchemaV1,
  type WorkshopValidationRestartDataV1,
} from '@/modules/validation/domain';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/contract';
import {
  WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS,
  workshopPackageAuditEvents,
  workshopPackages,
  workshopPublisherProfiles,
  workshopRoleGrants,
  workshopValidationRulesets,
  workshopValidationRuns,
  workshopValidationSnapshots,
} from '@/platform/database/schema';
import {
  workshopWorkflowDispatchFailureCodec,
} from '@/platform/workflow-dispatch';

import {
  WORKSHOP_VALIDATION_MANUAL_RESTART_EVENT_TYPE,
  workshopValidationManualRestartAuditCodec,
  type WorkshopValidationManualRestartAuditDataV1,
} from './manual-restart-audit';

type ManualRestartRecord = Readonly<{
  actor: WorkshopActor;
  sourceValidationRunId: string;
  clientRequestId: string;
  successorValidationRunId: string;
}>;

export type WorkshopValidationManualRestartRegistration = Readonly<{
  value: WorkshopValidationRestartDataV1;
  changed: boolean;
  dispatch: boolean;
}>;

export type WorkshopValidationManualRestartPersistence = Readonly<{
  registerManualRestart: (
    transaction: WorkshopDatabaseTransaction,
    record: ManualRestartRecord,
  ) => Promise<WorkshopValidationManualRestartRegistration>;
}>;

type ValidationRunContext = Readonly<{
  validationRunId: string;
  snapshotId: string;
  rulesetVersion: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  workflowRunId: string | null;
  dispatchAttemptCount: number;
  dispatchLeaseActive: boolean;
  dispatchFailureEnvelope: unknown | null;
  dispatchFailureHash: string | null;
  deadlineElapsed: boolean;
  createdByProfileId: string;
  draftId: string;
  revision: number;
  sourceDraftHash: string;
  snapshotHash: string;
  catalogHash: string;
  rulesetManifestHash: string;
}>;

type FailureEvidence = Readonly<{
  envelope: ReturnType<typeof workshopWorkflowDispatchFailureCodec.encode>;
  hash: string;
}> | null;

function validationError(
  code: 'VALIDATION_RUN_NOT_FOUND'
    | 'VALIDATION_RUN_STALE'
    | 'VALIDATION_INFRASTRUCTURE_FAILED',
  message: string,
): WorkshopValidationError {
  return new WorkshopValidationError(code, message);
}

function canonicalHash(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

function decodeFailureEvidence(
  envelope: unknown | null,
  hash: string | null,
): FailureEvidence {
  if (envelope === null && hash === null) return null;
  if (envelope === null || hash === null || canonicalHash(envelope) !== hash) {
    throw validationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'Workshop validation dispatch evidence is invalid',
    );
  }
  try {
    return Object.freeze({
      envelope: workshopWorkflowDispatchFailureCodec.encode(
        workshopWorkflowDispatchFailureCodec.decode(envelope).data,
      ),
      hash,
    });
  } catch {
    throw validationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'Workshop validation dispatch evidence is unsupported',
    );
  }
}

async function readRunContext(
  transaction: WorkshopDatabaseTransaction,
  validationRunId: string,
  lock: boolean,
): Promise<ValidationRunContext | null> {
  const query = transaction.select({
    validationRunId: workshopValidationRuns.validationRunId,
    snapshotId: workshopValidationRuns.snapshotId,
    rulesetVersion: workshopValidationRuns.rulesetVersion,
    status: workshopValidationRuns.status,
    workflowRunId: workshopValidationRuns.workflowRunId,
    dispatchAttemptCount: workshopValidationRuns.dispatchAttemptCount,
    dispatchLeaseActive: sql<boolean>`coalesce(
      ${workshopValidationRuns.dispatchLeaseExpiresAt}
        > statement_timestamp(),
      false
    )`,
    dispatchFailureEnvelope: workshopValidationRuns.dispatchFailureEnvelope,
    dispatchFailureHash: workshopValidationRuns.dispatchFailureHash,
    deadlineElapsed:
      sql<boolean>`${workshopValidationRuns.deadlineAt}
        <= statement_timestamp()`,
    createdByProfileId: workshopValidationRuns.createdByProfileId,
    draftId: workshopValidationSnapshots.draftId,
    revision: workshopValidationSnapshots.revision,
    sourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
    snapshotHash: workshopValidationSnapshots.snapshotHash,
    catalogHash: sql<string>`${workshopValidationSnapshots.contentEnvelope}
      #>> '{data,catalogHash}'`,
    rulesetManifestHash: workshopValidationRulesets.manifestHash,
  }).from(workshopValidationRuns).innerJoin(
    workshopValidationSnapshots,
    eq(workshopValidationSnapshots.snapshotId, workshopValidationRuns.snapshotId),
  ).innerJoin(
    workshopValidationRulesets,
    eq(
      workshopValidationRulesets.rulesetVersion,
      workshopValidationRuns.rulesetVersion,
    ),
  ).where(eq(
    workshopValidationRuns.validationRunId,
    validationRunId,
  )).limit(1);
  const rows = lock
    ? await query.for('update', { of: workshopValidationRuns })
    : await query;
  return rows[0] ?? null;
}

async function lockCurrentProfiles(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  sourceOwnerProfileId: string,
): Promise<WorkshopActor> {
  const profileIds = [...new Set([
    actor.profileId,
    sourceOwnerProfileId,
  ])].sort(compareBinaryText);
  const profiles = await transaction.select({
    profileId: workshopPublisherProfiles.profileId,
    publisherId: workshopPublisherProfiles.publisherId,
    status: workshopPublisherProfiles.status,
  }).from(workshopPublisherProfiles).where(inArray(
    workshopPublisherProfiles.profileId,
    profileIds,
  )).orderBy(
    asc(workshopPublisherProfiles.profileId),
  ).for('update');
  if (
    profiles.length !== profileIds.length
    || profiles.some((profile, index) => profile.profileId !== profileIds[index])
  ) {
    throw validationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'Workshop validation actor evidence is unavailable',
    );
  }
  const currentActorProfile = profiles.find(
    ({ profileId }) => profileId === actor.profileId,
  );
  if (
    !currentActorProfile
    || currentActorProfile.publisherId !== actor.publisherId
  ) {
    throw validationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'Workshop validation actor identity has changed',
    );
  }
  const grants = await transaction.select({
    role: workshopRoleGrants.role,
  }).from(workshopRoleGrants).where(and(
    eq(workshopRoleGrants.profileId, actor.profileId),
    isNull(workshopRoleGrants.revokedAt),
  )).orderBy(asc(workshopRoleGrants.role)).for('update');
  const parsed = workshopActorSchema.safeParse({
    ...currentActorProfile,
    roles: grants.map(({ role }) => role),
  });
  if (!parsed.success) {
    throw validationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'Workshop validation reviewer evidence is invalid',
    );
  }
  return parsed.data;
}

async function readAuditReplay(
  transaction: WorkshopDatabaseTransaction,
  record: ManualRestartRecord,
  packageRecordId: string,
): Promise<WorkshopValidationManualRestartRegistration | null> {
  const [event] = await transaction.select({
    packageRecordId: workshopPackageAuditEvents.packageRecordId,
    eventType: workshopPackageAuditEvents.eventType,
    actorProfileId: workshopPackageAuditEvents.actorProfileId,
    detailsEnvelope: workshopPackageAuditEvents.detailsEnvelope,
  }).from(workshopPackageAuditEvents).where(eq(
    workshopPackageAuditEvents.eventId,
    record.clientRequestId,
  )).limit(1).for('update');
  if (!event) return null;
  try {
    const details = workshopValidationManualRestartAuditCodec
      .decode(event.detailsEnvelope).data;
    if (
      event.packageRecordId !== packageRecordId
      || event.eventType !== WORKSHOP_VALIDATION_MANUAL_RESTART_EVENT_TYPE
      || event.actorProfileId !== record.actor.profileId
      || details.sourceValidationRunId !== record.sourceValidationRunId
    ) {
      throw new Error('Manual restart replay identity does not match');
    }
    return Object.freeze({
      value: workshopValidationRestartDataSchemaV1.parse({
        sourceValidationRunId: details.sourceValidationRunId,
        validationRunId: details.targetValidationRunId,
        action: details.action,
      }),
      changed: false,
      dispatch: false,
    });
  } catch {
    throw validationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'Workshop validation restart replay is invalid',
    );
  }
}

async function closeQueuedRun(
  transaction: WorkshopDatabaseTransaction,
  run: ValidationRunContext,
  clientRequestId: string,
): Promise<FailureEvidence> {
  if (run.status !== 'queued' || run.dispatchLeaseActive) {
    throw validationError(
      'VALIDATION_RUN_STALE',
      'The Workshop validation run is already active',
    );
  }
  const previousFailure = decodeFailureEvidence(
    run.dispatchFailureEnvelope,
    run.dispatchFailureHash,
  );
  const workflowRunId =
    run.workflowRunId ?? `manual-reset:${clientRequestId}`;
  const claimToken = uuidV7();
  const claimLease = sql.raw(
    `interval '${WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS} seconds'`,
  );
  const [claimed] = await transaction.update(workshopValidationRuns).set({
    status: 'running',
    workflowRunId,
    dispatchAcknowledgedAt: sql`coalesce(
      ${workshopValidationRuns.dispatchAcknowledgedAt},
      statement_timestamp()
    )`,
    nextDispatchAt: null,
    dispatchLeaseToken: null,
    dispatchLeaseExpiresAt: null,
    dispatchFailureEnvelope: null,
    dispatchFailureHash: null,
    dispatchUpdatedAt: sql`statement_timestamp()`,
    claimToken,
    claimGeneration: 1,
    attemptCount: 1,
    claimAcquiredAt: sql`statement_timestamp()`,
    claimExpiresAt: sql`statement_timestamp() + ${claimLease}`,
    startedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopValidationRuns.validationRunId, run.validationRunId),
    eq(workshopValidationRuns.status, 'queued'),
    or(
      isNull(workshopValidationRuns.dispatchLeaseExpiresAt),
      lte(
        workshopValidationRuns.dispatchLeaseExpiresAt,
        sql`statement_timestamp()`,
      ),
    ),
  )).returning({ validationRunId: workshopValidationRuns.validationRunId });
  if (!claimed) {
    throw validationError(
      'VALIDATION_RUN_STALE',
      'The Workshop validation run changed during restart',
    );
  }

  const report = validationExecutionReportCodec.encode(
    validationExecutionReportDataSchemaV1.parse({
      validationRunId: run.validationRunId,
      snapshotId: run.snapshotId,
      draftId: run.draftId,
      revision: run.revision,
      sourceDraftHash: run.sourceDraftHash,
      snapshotHash: run.snapshotHash,
      catalogHash: run.catalogHash,
      rulesetVersion: run.rulesetVersion,
      rulesetManifestHash: run.rulesetManifestHash,
      status: 'failed',
      failure: {
        code: 'rule_execution_timed_out',
        message: 'Validation Workflow was explicitly reset before completion',
        retryable: true,
      },
    }),
  );
  const [failed] = await transaction.update(workshopValidationRuns).set({
    status: 'failed',
    claimExpiresAt: null,
    reportEnvelope: report,
    reportHash: canonicalHash(report),
    completedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopValidationRuns.validationRunId, run.validationRunId),
    eq(workshopValidationRuns.status, 'running'),
    eq(workshopValidationRuns.workflowRunId, workflowRunId),
    eq(workshopValidationRuns.claimToken, claimToken),
    eq(workshopValidationRuns.claimGeneration, 1),
    sql`${workshopValidationRuns.claimExpiresAt} > statement_timestamp()`,
  )).returning({ validationRunId: workshopValidationRuns.validationRunId });
  if (!failed) {
    throw validationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'Workshop validation run could not be retired',
    );
  }
  return previousFailure;
}

async function createSuccessor(
  transaction: WorkshopDatabaseTransaction,
  predecessor: ValidationRunContext,
  successorValidationRunId: string,
): Promise<void> {
  const [created] = await transaction.insert(workshopValidationRuns).values({
    validationRunId: successorValidationRunId,
    snapshotId: predecessor.snapshotId,
    rulesetVersion: predecessor.rulesetVersion,
    createdByProfileId: predecessor.createdByProfileId,
  }).returning({ validationRunId: workshopValidationRuns.validationRunId });
  if (!created) {
    throw validationError(
      'VALIDATION_INFRASTRUCTURE_FAILED',
      'Workshop validation successor could not be created',
    );
  }
}

async function readActiveSuccessor(
  transaction: WorkshopDatabaseTransaction,
  source: ValidationRunContext,
): Promise<ValidationRunContext | null> {
  const [active] = await transaction.select({
    validationRunId: workshopValidationRuns.validationRunId,
  }).from(workshopValidationRuns).where(and(
    eq(workshopValidationRuns.snapshotId, source.snapshotId),
    eq(workshopValidationRuns.rulesetVersion, source.rulesetVersion),
    inArray(workshopValidationRuns.status, ['queued', 'running', 'completed']),
  )).orderBy(
    asc(workshopValidationRuns.createdAt),
    asc(workshopValidationRuns.validationRunId),
  ).limit(1).for('update', { of: workshopValidationRuns });
  return active
    ? readRunContext(transaction, active.validationRunId, false)
    : null;
}

function auditDetails(
  record: ManualRestartRecord,
  predecessor: ValidationRunContext,
  targetValidationRunId: string,
  action: 'successor_created' | 'successor_redispatched',
  previousFailure: FailureEvidence,
): WorkshopValidationManualRestartAuditDataV1 {
  return {
    sourceValidationRunId: record.sourceValidationRunId,
    predecessorValidationRunId: predecessor.validationRunId,
    targetValidationRunId,
    action,
    previousStatus: predecessor.status === 'queued' ? 'queued' : 'failed',
    previousWorkflowRunId: predecessor.workflowRunId,
    previousDispatchFailure: previousFailure?.envelope ?? null,
    previousDispatchFailureHash: previousFailure?.hash ?? null,
  };
}

async function registerManualRestart(
  transaction: WorkshopDatabaseTransaction,
  record: ManualRestartRecord,
): Promise<WorkshopValidationManualRestartRegistration> {
  const hint = await readRunContext(
    transaction,
    record.sourceValidationRunId,
    false,
  );
  if (!hint) {
    throw validationError(
      'VALIDATION_RUN_NOT_FOUND',
      'The requested Workshop validation run does not exist',
    );
  }
  const currentActor = await lockCurrentProfiles(
    transaction,
    record.actor,
    hint.createdByProfileId,
  );
  const [packageRow] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageType: workshopPackages.type,
    deletedAt: workshopPackages.deletedAt,
  }).from(workshopPackages).innerJoin(
    workshopValidationSnapshots,
    eq(
      workshopValidationSnapshots.packageRecordId,
      workshopPackages.packageRecordId,
    ),
  ).where(eq(
    workshopValidationSnapshots.snapshotId,
    hint.snapshotId,
  )).limit(1).for('update', { of: workshopPackages });
  if (
    !packageRow
    || packageRow.deletedAt !== null
    || !hasWorkshopReviewCapability(currentActor, packageRow.packageType)
  ) {
    throw validationError(
      'VALIDATION_RUN_NOT_FOUND',
      'The requested Workshop validation run does not exist',
    );
  }

  const source = await readRunContext(
    transaction,
    record.sourceValidationRunId,
    true,
  );
  if (!source || source.snapshotId !== hint.snapshotId) {
    throw validationError(
      'VALIDATION_RUN_NOT_FOUND',
      'The requested Workshop validation run does not exist',
    );
  }
  const replay = await readAuditReplay(
    transaction,
    record,
    packageRow.packageRecordId,
  );
  if (replay) return replay;

  let predecessor = source;
  let previousFailure: FailureEvidence;
  let targetValidationRunId: string;
  let action: 'successor_created' | 'successor_redispatched';

  if (source.status === 'queued') {
    previousFailure = await closeQueuedRun(
      transaction,
      source,
      record.clientRequestId,
    );
    await createSuccessor(
      transaction,
      source,
      record.successorValidationRunId,
    );
    targetValidationRunId = record.successorValidationRunId;
    action = 'successor_created';
  } else if (source.status === 'failed') {
    const active = await readActiveSuccessor(transaction, source);
    if (active === null) {
      previousFailure = decodeFailureEvidence(
        source.dispatchFailureEnvelope,
        source.dispatchFailureHash,
      );
      await createSuccessor(
        transaction,
        source,
        record.successorValidationRunId,
      );
      targetValidationRunId = record.successorValidationRunId;
      action = 'successor_created';
    } else if (
      active.status === 'queued'
      && !active.dispatchLeaseActive
      && active.dispatchAttemptCount === 0
      && active.workflowRunId === null
      && active.dispatchFailureEnvelope === null
      && active.dispatchFailureHash === null
      && !active.deadlineElapsed
    ) {
      const [prepared] = await transaction.update(workshopValidationRuns).set({
        nextDispatchAt: sql`statement_timestamp()`,
        dispatchUpdatedAt: sql`statement_timestamp()`,
        updatedAt: sql`statement_timestamp()`,
      }).where(and(
        eq(workshopValidationRuns.validationRunId, active.validationRunId),
        eq(workshopValidationRuns.status, 'queued'),
        isNull(workshopValidationRuns.workflowRunId),
        eq(workshopValidationRuns.dispatchAttemptCount, 0),
      )).returning({ validationRunId: workshopValidationRuns.validationRunId });
      if (!prepared) {
        throw validationError(
          'VALIDATION_RUN_STALE',
          'The Workshop validation successor changed during restart',
        );
      }
      predecessor = active;
      previousFailure = null;
      targetValidationRunId = active.validationRunId;
      action = 'successor_redispatched';
    } else if (active.status === 'queued' && !active.dispatchLeaseActive) {
      predecessor = active;
      previousFailure = await closeQueuedRun(
        transaction,
        active,
        record.clientRequestId,
      );
      await createSuccessor(
        transaction,
        active,
        record.successorValidationRunId,
      );
      targetValidationRunId = record.successorValidationRunId;
      action = 'successor_created';
    } else {
      throw validationError(
        'VALIDATION_RUN_STALE',
        'The Workshop validation successor is already active or settled',
      );
    }
  } else {
    throw validationError(
      'VALIDATION_RUN_STALE',
      'The Workshop validation run cannot be restarted in its current state',
    );
  }

  const details = auditDetails(
    record,
    predecessor,
    targetValidationRunId,
    action,
    previousFailure,
  );
  await transaction.insert(workshopPackageAuditEvents).values({
    eventId: record.clientRequestId,
    packageRecordId: packageRow.packageRecordId,
    eventType: WORKSHOP_VALIDATION_MANUAL_RESTART_EVENT_TYPE,
    actorProfileId: currentActor.profileId,
    detailsEnvelope: workshopValidationManualRestartAuditCodec.encode(details),
  });
  return Object.freeze({
    value: workshopValidationRestartDataSchemaV1.parse({
      sourceValidationRunId: record.sourceValidationRunId,
      validationRunId: targetValidationRunId,
      action,
    }),
    changed: true,
    dispatch: true,
  });
}

export function createDrizzleWorkshopValidationManualRestartPersistence():
WorkshopValidationManualRestartPersistence {
  return Object.freeze({ registerManualRestart });
}
