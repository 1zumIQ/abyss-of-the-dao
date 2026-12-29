import 'server-only';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type {
  CompletedValidationExecutionReportV1,
  FailedValidationExecutionReportV1,
  SubmittedVersionV1,
  ValidationExecutionReportDataV1,
  WorkshopValidationErrorCode,
} from '@daoyuan/validation/domain';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import type {
  StoredValidationSnapshotData,
} from '@daoyuan/domain/submission/validation-snapshot';

import type { FrozenWorkshopValidationCatalog } from './catalog';

type ValidationPersistenceFailure = Readonly<{
  ok: false;
  code: WorkshopValidationErrorCode;
  cause?: unknown;
}>;

type ValidationPersistenceSuccess<Value> = Readonly<{
  ok: true;
  value: Value;
}>;

export type ValidationPersistenceResult<Value> =
  | ValidationPersistenceSuccess<Value>
  | ValidationPersistenceFailure;

type ValidationRunPreparationIdentity = Readonly<{
  actor: WorkshopActor;
  draftId: string;
  expectedRevision: number;
  rulesetVersion: string;
}>;

export type ValidationRunPreparationAdmissionInput =
  ValidationRunPreparationIdentity & Readonly<{
    catalogHash: string;
  }>;

export type AdmittedValidationRunPreparation =
  ValidationRunPreparationIdentity & Readonly<{
    kind: 'admitted';
  }>;

export type ValidationRunPreparationDecision =
  | AdmittedValidationRunPreparation
  | Readonly<{
    kind: 'reused';
    prepared: PreparedValidationRun;
  }>;

type PrepareValidationRunRecord = Readonly<{
  /** The actor, Draft revision and ruleset admission accepted in this transaction. */
  admission: AdmittedValidationRunPreparation;
  snapshotId: string;
  validationRunId: string;
  catalog: FrozenWorkshopValidationCatalog;
}>;

export type PreparedValidationRun = Readonly<{
  validationRunId: string;
  created: boolean;
  run: PersistedValidationRunRead;
}>;

export type LegacyValidationSnapshot = Readonly<{ envelope: unknown; sha256: string; payloadBytes: number }>;

export type ActiveValidationRun = Readonly<{
  validationRunId: string;
  snapshotId: string;
  snapshotHash: string;
  rulesetVersion: string;
  snapshot: StoredValidationSnapshotData;
  /** A marked frozen snapshot's stored form, verified once its bodies are reconstructed. */
  legacySnapshot?: LegacyValidationSnapshot | null;
  deadlineAt: Date;
}>;

export type BeginValidationExecutionResult =
  | Readonly<{ kind: 'active'; value: ActiveValidationRun }>
  | Readonly<{ kind: 'obsolete' }>
  | Readonly<{ kind: 'settled'; run: PersistedValidationRunRead }>;

type FinalizeValidationRunRecord = Readonly<{
  /** Verified in-memory execution returned by beginExecution; never a wire input. */
  execution: ActiveValidationRun;
  report: ValidationExecutionReportDataV1;
}>;

type PersistedValidationRunState =
  | Readonly<{ status: 'queued'; reportHash: null; report: null }>
  | Readonly<{ status: 'running'; startedAt: Date; reportHash: null; report: null }>
  | Readonly<{
      status: 'completed';
      startedAt: Date;
      completedAt: Date;
      reportHash: string;
      report: CompletedValidationExecutionReportV1;
    }>
  | Readonly<{
      status: 'failed';
      /** Null exactly when the Workflow never started. */
      startedAt: Date | null;
      completedAt: Date;
      reportHash: string;
      report: FailedValidationExecutionReportV1;
    }>;

/** A run row whose snapshot lineage, report and times were verified against each other. */
export type PersistedValidationRunRead = PersistedValidationRunState & Readonly<{
  validationRunId: string;
  snapshotId: string;
  draftId: string;
  revision: number;
  snapshotHash: string;
  catalogHash: string;
  rulesetVersion: string;
  createdAt: Date;
  currentRevision: number;
  currentWorkflowStatus: string;
  draftFrozen: boolean;
}>;

/** Execution does not consume the current Draft or the run's presentation metadata. */
export type ValidationExecutionRead = Pick<PersistedValidationRunRead, 'validationRunId' | 'status'>;

export type ReadValidationRunRecord = Readonly<{
  actor: WorkshopActor;
  validationRunId: string;
}>;

/**
 * The package, usage ledger, workflow and Draft rows beginSubmission locked,
 * as read under those locks. Promotion consumes these facts instead of
 * re-reading the rows, so it is valid only inside the transaction that
 * locked them.
 */
export type LockedSubmissionTarget = Readonly<{
  actor: WorkshopActor;
  packageRecordId: string;
  packageId: string;
  packageType: WorkshopPackageType;
  ownerProfileId: string | null;
  workItemId: string;
  baseReleaseId: string | null;
  draftId: string;
  revision: number;
  sourceDraftHash: string;
  sourceDraftPayloadBytes: number;
  /** Locked ledgers, ordered by profile ID: the package owner and every private image owner. */
  lockedUsageLedgers: readonly Readonly<{
    profileId: string;
    unpublishedContentBytes: number;
  }>[];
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
  report: CompletedValidationExecutionReportV1;
  content: VerifiedSubmissionContent;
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

/** Stored content whose hash, length, schema and snapshot projection were verified, with its decoded data. */
export type VerifiedSubmissionContent = EncodedSubmissionContent & Readonly<{
  data: StoredSubmissionContentData;
}>;

export type PromoteValidationSubmissionRecord = Readonly<{
  /** Names its locked target, so it is valid only in the transaction that loaded it. */
  candidate: ValidationSubmissionCandidate;
  submissionId: string;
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
  beginExecution(
    transaction: Transaction,
    validationRunId: string,
  ): Promise<ValidationPersistenceResult<BeginValidationExecutionResult>>;
  finalizeRun(
    transaction: Transaction,
    record: FinalizeValidationRunRecord,
  ): Promise<ValidationPersistenceResult<ValidationExecutionRead | null>>;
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

