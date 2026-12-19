import 'server-only';
import type { WorkshopEntryContent } from '@daoyuan/domain/entry-content';
import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import type {
  SubmissionOriginal as ScriptReviewReplacementOriginal,
  SubmissionOriginalRequest as ScriptReviewReplacementOriginalRequest,
  SubmissionOriginalReader as ScriptReviewReplacementOriginalReader,
} from '@daoyuan/domain/submission/content';


import type {
  ScriptReviewAttemptReason,
  ScriptReviewAttemptStatus,
  ScriptReviewFailureDataV1,
  ScriptReviewToolStage,
} from '@daoyuan/script-review/domain/attempt';
import type {
  ScriptReviewDecisionAnalysisState,
  ScriptReviewDecisionRecord,
  ScriptReviewShownState,
} from '@daoyuan/script-review/domain/decision-evidence';

export type ScriptReviewPersistenceFailureCode =
  | 'not_found'
  | 'snapshot_mismatch'
  | 'state_conflict'
  | 'data_integrity'
  /** A script replacement's target original could not be read, so its patched code is unknown. */
  | 'replacement_original_unavailable'
  /** A script replacement's patch does not apply to its target original or yields no valid script. */
  | 'replacement_patch_invalid';

export type ScriptReviewPersistenceResult<Value> =
  | Readonly<{ ok: true; value: Value }>
  | Readonly<{ ok: false; code: ScriptReviewPersistenceFailureCode; cause?: unknown }>;

/**
 * One script entry's reviewed code: an added script's authored code exactly as
 * the frozen submission stores it, or a script replacement's patched target.
 */
export type ScriptReviewScriptSource = Pick<ScriptReviewSubjectScript, 'entryId' | 'content'>;

type ScriptBody = WorkshopEntryContent<'script'>;

/** The Agent's claims format names the native button field `buttons`. */
export type ScriptReviewSubjectScript = Readonly<Pick<ScriptBody, 'name' | 'content' | 'enabled' | 'info'> & {
  entryId: string;
  buttons: ReadonlyData<ScriptBody['button']>;
  data: Readonly<ScriptBody['data']>;
}>;

/** The frozen review subject: the author's package description and every script entry. */
export type ScriptReviewSubject = Readonly<{
  summary: string;
  readme: string | null;
  scripts: readonly ScriptReviewSubjectScript[];
}>;

export type { ScriptReviewReplacementOriginal, ScriptReviewReplacementOriginalRequest, ScriptReviewReplacementOriginalReader };

/** Exact private R2 object holding one attempt's formal report body. */
export type ScriptReviewReportDescriptor = Readonly<{
  pathname: string;
  sha256: string;
  byteLength: number;
  etag: string;
}>;

export type ScriptReviewAttempt = Readonly<{
  attemptId: string;
  submissionId: string;
  packageRecordId: string;
  snapshotHash: string;
  reason: ScriptReviewAttemptReason;
  status: ScriptReviewAttemptStatus;
  reviewConfigurationId: string;
  agentBypassThreshold: number;
  /** The administrator who started a retry; `null` for the initial attempt and earlier retries. */
  initiatedByProfileId: string | null;
  /** Tool stages this attempt skips, in canonical order; empty unless a retry bypassed them. */
  bypassedToolStages: readonly ScriptReviewToolStage[];
  report: ScriptReviewReportDescriptor | null;
  failure: ScriptReviewFailureDataV1 | null;
  createdAt: string;
  startedAt: string | null;
  settledAt: string | null;
}>;

/** Configuration is fixed per attempt; operator changes apply only to new attempts. */
export type AdmitScriptReviewAttemptRecord = Readonly<{
  attemptId: string;
  submissionId: string;
  expectedSnapshotHash: string;
  reviewConfigurationId: string;
  agentBypassThreshold: number;
}>;

/**
 * An administrator's retry of the attempt they saw fail, which must still be
 * the submission's latest. Empty bypassed stages make a plain retry.
 */
export type AdmitScriptReviewRetryRecord = AdmitScriptReviewAttemptRecord & Readonly<{
  afterAttemptId: string;
  initiatedByProfileId: string;
  bypassedToolStages: readonly ScriptReviewToolStage[];
}>;

export type AdmitScriptReviewAttemptResult = Readonly<{
  changed: boolean;
  attempt: ScriptReviewAttempt;
}>;

/** The analysis Workflow run that owns an attempt once it starts it. */
export type ScriptReviewAnalysisRun = Readonly<{
  attemptId: string;
  workflowRunId: string;
}>;

export type SettleScriptReviewAttemptRecord = ScriptReviewAnalysisRun & (
  | Readonly<{
      status: 'completed';
      report: ScriptReviewReportDescriptor;
    }>
  | Readonly<{
      status: 'failed';
      failure: ScriptReviewFailureDataV1;
      /** Present when partial evidence was saved; absent when the report itself failed. */
      report: ScriptReviewReportDescriptor | null;
    }>
);

/**
 * Attempt repositories run inside the caller's transaction. Admission, start
 * and settlement replays with the same facts succeed without changes.
 */
/** Reads a verified private resource after the transaction that opened it has ended. */
export type ScriptReviewDeferredRead<Value> = () => Promise<ScriptReviewPersistenceResult<Value>>;

export type ScriptReviewAttemptPersistence<Transaction> = Readonly<{
  /** Sorted script entry IDs of the verified frozen content of the submitted snapshot. */
  readSubmissionScriptEntryIds: (
    transaction: Transaction,
    snapshot: Pick<AdmitScriptReviewAttemptRecord, 'submissionId' | 'expectedSnapshotHash'>,
  ) => Promise<ScriptReviewPersistenceResult<readonly string[]>>;
  /**
   * The display name of each added script entry of that verified content,
   * read without its resource. A replacement has no name of its own and is
   * identified by its entry ID.
   */
  readSubmissionScriptNames: (
    transaction: Transaction,
    snapshot: Pick<AdmitScriptReviewAttemptRecord, 'submissionId' | 'expectedSnapshotHash'>,
  ) => Promise<ScriptReviewPersistenceResult<Readonly<Record<string, string>>>>;
  /**
   * The reviewed code of every script entry of that verified content, sorted
   * by entry ID; a script replacement contributes its patched target.
   */
  readSubmissionScripts: (
    transaction: Transaction,
    snapshot: Pick<AdmitScriptReviewAttemptRecord, 'submissionId' | 'expectedSnapshotHash'>,
  ) => Promise<ScriptReviewPersistenceResult<ScriptReviewDeferredRead<readonly ScriptReviewScriptSource[]>>>;
  /**
   * The package summary, README and script entries of that verified content,
   * scripts sorted by entry ID; a script replacement is its patched target.
   */
  readSubmissionReviewSubject: (
    transaction: Transaction,
    snapshot: Pick<AdmitScriptReviewAttemptRecord, 'submissionId' | 'expectedSnapshotHash'>,
  ) => Promise<ScriptReviewPersistenceResult<ScriptReviewDeferredRead<ScriptReviewSubject>>>;
  admitInitialAttempt: (
    transaction: Transaction,
    record: AdmitScriptReviewAttemptRecord,
  ) => Promise<ScriptReviewPersistenceResult<AdmitScriptReviewAttemptResult>>;
  /**
   * A retry follows only settled failures, after the latest one the caller
   * names; a completed analysis is never rerun. A replay by attempt ID must
   * repeat the same retry.
   */
  admitRetryAttempt: (
    transaction: Transaction,
    record: AdmitScriptReviewRetryRecord,
  ) => Promise<ScriptReviewPersistenceResult<AdmitScriptReviewAttemptResult>>;
  /** Starts a pending attempt; only its stable Workflow ID can start or settle it. */
  startAttempt: (
    transaction: Transaction,
    run: ScriptReviewAnalysisRun,
  ) => Promise<ScriptReviewPersistenceResult<ScriptReviewAttempt>>;
  settleAttempt: (
    transaction: Transaction,
    record: SettleScriptReviewAttemptRecord,
  ) => Promise<ScriptReviewPersistenceResult<ScriptReviewAttempt>>;
  readAttempt: (
    transaction: Transaction,
    attemptId: string,
  ) => Promise<ScriptReviewPersistenceResult<ScriptReviewAttempt>>;
  listSubmissionAttempts: (
    transaction: Transaction,
    submissionId: string,
  ) => Promise<ScriptReviewPersistenceResult<readonly ScriptReviewAttempt[]>>;
}>;

/** The analysis evidence of one fresh Review decision, written in its transaction. */
export type InsertScriptReviewDecisionEvidenceRecord = Readonly<{
  decisionId: string;
  submissionId: string;
  packageRecordId: string;
  shown: ScriptReviewShownState;
  atDecision: ScriptReviewDecisionAnalysisState;
}>;

/**
 * Decision evidence repositories run inside the caller's transaction. Evidence
 * is written once per decision and is immutable history.
 */
export type ScriptReviewDecisionEvidencePersistence<Transaction> = Readonly<{
  insertDecisionEvidence: (
    transaction: Transaction,
    record: InsertScriptReviewDecisionEvidenceRecord,
  ) => Promise<ScriptReviewPersistenceResult<ScriptReviewDecisionRecord>>;
  /** The evidence of the submission's decision; `null` before a decision or when it recorded none. */
  readSubmissionDecisionEvidence: (
    transaction: Transaction,
    submissionId: string,
  ) => Promise<ScriptReviewPersistenceResult<ScriptReviewDecisionRecord | null>>;
}>;
