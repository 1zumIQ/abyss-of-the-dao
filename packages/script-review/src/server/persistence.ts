import 'server-only';

import type {
  ScriptReviewAttemptReason,
  ScriptReviewAttemptStatus,
  ScriptReviewFailureDataV1,
  ScriptReviewToolStage,
} from '@daoyuan/script-review/domain/attempt';
import type { WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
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
export type ScriptReviewScriptSource = Readonly<{ entryId: string; content: string }>;

/** A script entry as the Agent reviews it: its code and the authored fields that describe it. */
export type ScriptReviewSubjectScript = ScriptReviewScriptSource & Readonly<{
  name: string;
  enabled: boolean;
  info: string;
  buttons: Readonly<{ enabled: boolean; buttons: readonly Readonly<{ name: string; visible: boolean }>[] }>;
  /** The script's initial `data`, a JSON object. */
  data: Readonly<Record<string, unknown>>;
}>;

/** The frozen review subject: the author's package description and every script entry. */
export type ScriptReviewSubject = Readonly<{
  summary: string;
  readme: string | null;
  scripts: readonly ScriptReviewSubjectScript[];
}>;

/**
 * Asks for the exact published original of the entry a script replacement
 * patches. `ownerRange` is the submission's direct dependency range on the
 * target owner (`daoyuan.core` or the target Mod or DLC), which Submission
 * Content requires for every replacement.
 */
export type ScriptReviewReplacementOriginalRequest = Readonly<{
  submissionId: string;
  target: WorkshopEntryPatchTarget;
  ownerRange: string;
}>;

/**
 * The target's original as normalized Entry Content (the script body:
 * `name`, `content`, `button`, ...), with the exact owner version it was read
 * from, or `unavailable` when no admitted owner version can supply a verified
 * original (missing, withdrawn, another kind, or unreadable).
 */
export type ScriptReviewReplacementOriginal =
  | Readonly<{ status: 'available'; ownerVersion: string; content: unknown }>
  | Readonly<{ status: 'unavailable' }>;

/**
 * Reads replacement originals for Script Review; the app composition
 * implements it over registered card source and verified release content.
 * It must answer the same original for the same submission every time, for
 * example the newest owner version the range admits in the submission's
 * frozen validation catalog, so every stage and retry of an attempt analyses
 * the same patched code. It runs after the transaction that read the
 * submission and may fetch private storage; a thrown error reads as
 * unavailable.
 */
export type ScriptReviewReplacementOriginalReader = (
  request: ScriptReviewReplacementOriginalRequest,
) => Promise<ScriptReviewReplacementOriginal>;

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
