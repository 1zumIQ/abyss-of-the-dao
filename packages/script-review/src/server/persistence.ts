import 'server-only';

import type {
  ScriptReviewAttemptReason,
  ScriptReviewAttemptStatus,
  ScriptReviewFailureDataV1,
} from '@daoyuan/script-review/domain/attempt';

export type ScriptReviewPersistenceFailureCode =
  | 'not_found'
  | 'snapshot_mismatch'
  | 'state_conflict'
  | 'data_integrity';

export type ScriptReviewPersistenceResult<Value> =
  | Readonly<{ ok: true; value: Value }>
  | Readonly<{ ok: false; code: ScriptReviewPersistenceFailureCode; cause?: unknown }>;

/** One script entry's authored code, exactly as the frozen submission stores it. */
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
export type ScriptReviewAttemptPersistence<Transaction> = Readonly<{
  /** Sorted script entry IDs of the verified frozen content of the submitted snapshot. */
  readSubmissionScriptEntryIds: (
    transaction: Transaction,
    snapshot: Pick<AdmitScriptReviewAttemptRecord, 'submissionId' | 'expectedSnapshotHash'>,
  ) => Promise<ScriptReviewPersistenceResult<readonly string[]>>;
  /** The authored code of every script entry of that verified content, sorted by entry ID. */
  readSubmissionScripts: (
    transaction: Transaction,
    snapshot: Pick<AdmitScriptReviewAttemptRecord, 'submissionId' | 'expectedSnapshotHash'>,
  ) => Promise<ScriptReviewPersistenceResult<readonly ScriptReviewScriptSource[]>>;
  /** The package summary, README and script entries of that verified content, scripts sorted by entry ID. */
  readSubmissionReviewSubject: (
    transaction: Transaction,
    snapshot: Pick<AdmitScriptReviewAttemptRecord, 'submissionId' | 'expectedSnapshotHash'>,
  ) => Promise<ScriptReviewPersistenceResult<ScriptReviewSubject>>;
  admitInitialAttempt: (
    transaction: Transaction,
    record: AdmitScriptReviewAttemptRecord,
  ) => Promise<ScriptReviewPersistenceResult<AdmitScriptReviewAttemptResult>>;
  /** A retry follows only settled failures; a completed analysis is never rerun. */
  admitRetryAttempt: (
    transaction: Transaction,
    record: AdmitScriptReviewAttemptRecord,
  ) => Promise<ScriptReviewPersistenceResult<AdmitScriptReviewAttemptResult>>;
  /**
   * Starts a pending attempt for one Workflow run and records that run unless
   * dispatch acknowledged it already; only the same run replays or settles it.
   */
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
