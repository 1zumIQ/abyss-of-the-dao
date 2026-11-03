import 'server-only';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type {
  SubmittedVersionV1,
  ValidationExecutionReportDataV1,
  WorkshopValidationErrorCode,
} from '@daoyuan/validation/domain';
import type {
  StoredValidationSnapshotData,
} from '@daoyuan/domain/submission/validation-snapshot';

import type { FrozenWorkshopValidationCatalog } from './catalog';

type ValidationPersistenceFailure = Readonly<{
  ok: false;
  code: WorkshopValidationErrorCode;
  cause?: unknown;
  retryAfterSeconds?: number;
}>;

type ValidationPersistenceSuccess<Value> = Readonly<{
  ok: true;
  value: Value;
}>;

export type ValidationPersistenceResult<Value> =
  | ValidationPersistenceSuccess<Value>
  | ValidationPersistenceFailure;

export type ValidationRunPreparationIdentity = Readonly<{
  actor: WorkshopActor;
  draftId: string;
  expectedRevision: number;
  rulesetVersion: string;
}>;

export type ValidationRunPreparationAdmissionInput =
  ValidationRunPreparationIdentity & Readonly<{
    catalogHash?: string;
  }>;

export type AdmittedValidationRunPreparation =
  ValidationRunPreparationIdentity & Readonly<{
    kind: 'admitted';
  }>;

export type ValidationRunPreparationDecision =
  | AdmittedValidationRunPreparation
  | Readonly<{ kind: 'catalog_required' }>
  | Readonly<{
    kind: 'reused';
    prepared: PreparedValidationRun;
  }>;

type PrepareValidationRunRecord = Readonly<{
  actor: WorkshopActor;
  draftId: string;
  expectedRevision: number;
  snapshotId: string;
  validationRunId: string;
  catalog: FrozenWorkshopValidationCatalog;
  registry: Readonly<{ rulesetVersion: string }>;
  admission: AdmittedValidationRunPreparation;
}>;

export type PreparedValidationRun = Readonly<{
  validationRunId: string;
  created: boolean;
  run: PersistedValidationRunRead;
}>;

type ValidationRunClaim = Readonly<{
  validationRunId: string;
  workflowRunId: string;
  claimToken: string;
  claimGeneration: number;
}>;

export type LegacyValidationSnapshot = Readonly<{ envelope: unknown; sha256: string; payloadBytes: number }>;

export type ClaimedValidationRun = Readonly<{
  claim: ValidationRunClaim;
  run: PersistedValidationRunRead;
  snapshotId: string;
  snapshotHash: string;
  rulesetVersion: string;
  snapshot: StoredValidationSnapshotData;
  /** A marked frozen snapshot's stored form, verified once its bodies are reconstructed. */
  legacySnapshot?: LegacyValidationSnapshot | null;
  attemptCount: number;
  canRetry: boolean;
  deadlineAt: Date;
}>;

export type ClaimValidationRunResult =
  | Readonly<{ kind: 'claimed'; value: ClaimedValidationRun }>
  | Readonly<{ kind: 'exhausted'; value: ClaimedValidationRun }>
  | Readonly<{
    kind: 'busy';
    run: PersistedValidationRunRead;
    retryAfterSeconds: number;
  }>
  | Readonly<{ kind: 'settled'; run: PersistedValidationRunRead }>;

export type ValidationWorkflowRecoveryCandidate = Readonly<{
  validationRunId: string;
  workflowRunId: string;
  claimToken: string;
  claimGeneration: number;
  claimExpiresAt: Date;
  deadlineAt: Date;
  recoveryAttemptCount: number;
  recoveryObservedAt: Date | null;
}>;

export type ValidationWorkflowRecoveryClaim = Omit<
  ValidationWorkflowRecoveryCandidate,
  'recoveryObservedAt'
> & Readonly<{ recoveryObservedAt: Date }>;

type FinalizeValidationRunRecord = Readonly<{
  /** Verified in-memory execution returned by claimRun; never a wire input. */
  execution: ClaimedValidationRun;
  report: ValidationExecutionReportDataV1;
}>;

export type PersistedValidationRunRead = Readonly<{
  validationRunId: string;
  snapshotId: string;
  draftId: string;
  revision: number;
  snapshotHash: string;
  catalogHash: string;
  rulesetVersion: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  reportHash: string | null;
  report: ValidationExecutionReportDataV1 | null;
  currentRevision: number;
  currentWorkflowStatus: string;
  draftFrozen: boolean;
}>;

export type ReadValidationRunRecord = Readonly<{
  actor: WorkshopActor;
  validationRunId: string;
}>;

export type LockedSubmissionTarget = Readonly<{
  actor: WorkshopActor;
  packageRecordId: string;
  packageId: string;
  packageType: 'dlc' | 'mod';
  ownerProfileId: string | null;
  workItemId: string;
  draftId: string;
  revision: number;
  sourceDraftHash: string;
  sourceDraftPayloadBytes: number;
  prelockedUsageProfileIds: readonly string[];
}>;

export type BeginValidationSubmissionResult =
  | Readonly<{ kind: 'replay'; submission: SubmittedVersionV1 }>
  | Readonly<{ kind: 'locked'; target: LockedSubmissionTarget }>;

export type BeginValidationSubmissionRecord = Readonly<{
  actor: WorkshopActor;
  draftId: string;
  expectedRevision: number;
}>;

export type ValidationSubmissionCandidate = Readonly<{
  target: LockedSubmissionTarget;
  validationRunId: string;
  snapshotId: string;
  snapshotHash: string;
  snapshot: StoredValidationSnapshotData;
  rulesetVersion: string;
  reportHash: string;
  report: ValidationExecutionReportDataV1 & Readonly<{ status: 'completed' }>;
  content: EncodedSubmissionContent;
}>;

export type LoadValidationSubmissionCandidateRecord = Readonly<{
  target: LockedSubmissionTarget;
  catalogHash: string;
  registry: Readonly<{ rulesetVersion: string }>;
}>;

export type EncodedSubmissionContent = Readonly<{
  envelope: unknown;
  contentHash: string;
  payloadBytes: number;
  assetIds: readonly string[];
}>;

export type PromoteValidationSubmissionRecord = Readonly<{
  actor: WorkshopActor;
  target: LockedSubmissionTarget;
  candidate: ValidationSubmissionCandidate;
  submissionId: string;
  content: EncodedSubmissionContent;
}>;

export type PromotedValidationSubmission = Readonly<{
  submission: SubmittedVersionV1;
  cleanupOutboxIds: readonly string[];
}>;

export interface WorkshopValidationPersistence<Transaction> {
  admitRunPreparation(
    transaction: Transaction,
    identity: ValidationRunPreparationAdmissionInput,
  ): Promise<ValidationPersistenceResult<ValidationRunPreparationDecision>>;
  prepareRun(
    transaction: Transaction,
    record: PrepareValidationRunRecord,
  ): Promise<ValidationPersistenceResult<PreparedValidationRun>>;
  claimRun(
    transaction: Transaction,
    validationRunId: string,
    workflowRunId: string,
    claimToken: string,
  ): Promise<ValidationPersistenceResult<ClaimValidationRunResult>>;
  claimRunForRecovery(
    transaction: Transaction,
    recovery: ValidationWorkflowRecoveryClaim,
    claimToken: string,
  ): Promise<ValidationPersistenceResult<ClaimValidationRunResult | null>>;
  renewRunClaim(
    transaction: Transaction,
    claim: ValidationRunClaim,
  ): Promise<ValidationPersistenceResult<ValidationRunClaim>>;
  releaseRunClaim(
    transaction: Transaction,
    claim: ValidationRunClaim,
  ): Promise<ValidationPersistenceResult<ValidationRunClaim>>;
  finalizeRun(
    transaction: Transaction,
    record: FinalizeValidationRunRecord,
  ): Promise<ValidationPersistenceResult<PersistedValidationRunRead>>;
  readRun(
    transaction: Transaction,
    record: ReadValidationRunRecord,
  ): Promise<ValidationPersistenceResult<PersistedValidationRunRead>>;
  beginSubmission(
    transaction: Transaction,
    record: BeginValidationSubmissionRecord,
  ): Promise<ValidationPersistenceResult<BeginValidationSubmissionResult>>;
  loadSubmissionCandidate(
    transaction: Transaction,
    record: LoadValidationSubmissionCandidateRecord,
  ): Promise<ValidationPersistenceResult<ValidationSubmissionCandidate>>;
  promoteSubmission(
    transaction: Transaction,
    record: PromoteValidationSubmissionRecord,
  ): Promise<ValidationPersistenceResult<PromotedValidationSubmission>>;
}

