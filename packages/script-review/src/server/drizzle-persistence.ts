import 'server-only';

import { asc, eq } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopScriptEntryIds, workshopScriptEntrySources } from '@daoyuan/domain/entry-content/facts';
import { submissionContentCodec } from '@daoyuan/domain/submission/content';
import {
  workshopScriptReviewAttempts,
  workshopSubmissionLineage,
  workshopSubmissions,
} from '@daoyuan/database/workshop/schema';
import { canonicalJsonIdentity, canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import {
  scriptReviewAttemptSettled,
  scriptReviewBypassedStagesSchema,
  scriptReviewFailureCodec,
  type ScriptReviewToolStage,
} from '@daoyuan/script-review/domain/attempt';

import type {
  AdmitScriptReviewAttemptRecord,
  AdmitScriptReviewAttemptResult,
  AdmitScriptReviewRetryRecord,
  ScriptReviewAnalysisRun,
  ScriptReviewAttempt,
  ScriptReviewAttemptPersistence,
  ScriptReviewPersistenceFailureCode,
  ScriptReviewPersistenceResult,
  ScriptReviewScriptSource,
  ScriptReviewSubject,
  ScriptReviewSubjectScript,
  SettleScriptReviewAttemptRecord,
} from './persistence';

type AttemptRow = typeof workshopScriptReviewAttempts.$inferSelect;
type Result<Value> = Promise<ScriptReviewPersistenceResult<Value>>;

function failure<Value>(
  code: ScriptReviewPersistenceFailureCode,
  cause?: unknown,
): ScriptReviewPersistenceResult<Value> {
  return Object.freeze({ ok: false, code, ...(cause === undefined ? {} : { cause }) });
}

/** Projects stored rows, reporting undecodable or tampered rows as data integrity failures. */
function decode<Value>(build: () => Value): ScriptReviewPersistenceResult<Value> {
  try {
    return Object.freeze({ ok: true, value: build() });
  } catch (cause) {
    return failure('data_integrity', cause);
  }
}

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function projectAttempt(row: AttemptRow): ScriptReviewAttempt {
  let failureData: ScriptReviewAttempt['failure'] = null;
  if (row.failureEnvelope !== null) {
    if (canonicalJsonSha256(row.failureEnvelope) !== row.failureHash) {
      throw new Error('Script Review failure envelope does not match its recorded hash');
    }
    failureData = Object.freeze(scriptReviewFailureCodec.decode(row.failureEnvelope).data);
  }
  return Object.freeze({
    attemptId: row.attemptId,
    submissionId: row.submissionId,
    packageRecordId: row.packageRecordId,
    snapshotHash: row.snapshotHash,
    reason: row.reason,
    status: row.status,
    reviewConfigurationId: row.reviewConfigurationId,
    agentBypassThreshold: row.agentBypassThreshold,
    initiatedByProfileId: row.initiatedByProfileId,
    bypassedToolStages: Object.freeze(scriptReviewBypassedStagesSchema.parse(row.bypassedToolStages ?? [])),
    report: row.reportPathname === null ? null : Object.freeze({
      pathname: row.reportPathname,
      sha256: row.reportSha256!,
      byteLength: row.reportByteLength!,
      etag: row.reportEtag!,
    }),
    failure: failureData,
    createdAt: row.createdAt.toISOString(),
    startedAt: iso(row.startedAt),
    settledAt: iso(row.settledAt),
  });
}

function admitted(row: AttemptRow, changed: boolean): ScriptReviewPersistenceResult<AdmitScriptReviewAttemptResult> {
  return decode(() => Object.freeze({ changed, attempt: projectAttempt(row) }));
}

function sameConfiguration(row: AttemptRow, record: AdmitScriptReviewAttemptRecord): boolean {
  return row.reviewConfigurationId === record.reviewConfigurationId
    && row.agentBypassThreshold === record.agentBypassThreshold;
}

async function lockAttempt(
  transaction: WorkshopDatabaseTransaction,
  attemptId: string,
): Promise<AttemptRow | undefined> {
  const [row] = await transaction.select().from(workshopScriptReviewAttempts)
    .where(eq(workshopScriptReviewAttempts.attemptId, attemptId))
    .for('update');
  return row;
}

function submissionAttempts(transaction: WorkshopDatabaseTransaction, submissionId: string) {
  return transaction.select().from(workshopScriptReviewAttempts)
    .where(eq(workshopScriptReviewAttempts.submissionId, submissionId))
    .orderBy(asc(workshopScriptReviewAttempts.createdAt), asc(workshopScriptReviewAttempts.attemptId));
}

/**
 * Serializes admissions per submission (submission before attempts, per the
 * Workshop lock order) and proves the expected submitted snapshot.
 */
async function lockSubmittedSnapshot(
  transaction: WorkshopDatabaseTransaction,
  record: AdmitScriptReviewAttemptRecord,
): Result<string> {
  const [submission] = await transaction.select({
    submissionId: workshopSubmissions.submissionId,
  }).from(workshopSubmissions)
    .where(eq(workshopSubmissions.submissionId, record.submissionId))
    .for('no key update');
  if (!submission) return failure('not_found');
  const [lineage] = await transaction.select({
    packageRecordId: workshopSubmissionLineage.packageRecordId,
    snapshotHash: workshopSubmissionLineage.snapshotHash,
  }).from(workshopSubmissionLineage)
    .where(eq(workshopSubmissionLineage.submissionId, record.submissionId));
  if (!lineage) return failure('data_integrity');
  if (lineage.snapshotHash !== record.expectedSnapshotHash) return failure('snapshot_mismatch');
  return Object.freeze({ ok: true, value: lineage.packageRecordId });
}

type SubmissionSnapshot = Pick<AdmitScriptReviewAttemptRecord, 'submissionId' | 'expectedSnapshotHash'>;
type SubmissionContent = ReturnType<typeof submissionContentCodec.decode>['data'];
type ScriptSubjectEntry = Readonly<{
  type: 'script';
  content: Omit<ScriptReviewSubjectScript, 'entryId' | 'buttons'> & Readonly<{ button: ScriptReviewSubjectScript['buttons'] }>;
}>;

/** The submitted snapshot's frozen content, verified against its recorded identity. */
async function readVerifiedContent<Value>(
  transaction: WorkshopDatabaseTransaction,
  snapshot: SubmissionSnapshot,
  project: (content: SubmissionContent) => Value,
): Result<Value> {
  const [lineage] = await transaction.select({
    snapshotHash: workshopSubmissionLineage.snapshotHash,
    contentEnvelope: workshopSubmissionLineage.contentEnvelope,
    contentHash: workshopSubmissionLineage.contentHash,
    payloadBytes: workshopSubmissionLineage.payloadBytes,
  }).from(workshopSubmissionLineage)
    .where(eq(workshopSubmissionLineage.submissionId, snapshot.submissionId));
  if (!lineage) return failure('not_found');
  if (lineage.snapshotHash !== snapshot.expectedSnapshotHash) return failure('snapshot_mismatch');
  return decode(() => {
    const identity = canonicalJsonIdentity(lineage.contentEnvelope);
    if (identity.sha256 !== lineage.contentHash || identity.payloadBytes !== lineage.payloadBytes) {
      throw new Error('Frozen submission content does not match its recorded identity');
    }
    return project(submissionContentCodec.decode(lineage.contentEnvelope).data);
  });
}

function readSubmissionScriptEntryIds(
  transaction: WorkshopDatabaseTransaction,
  snapshot: SubmissionSnapshot,
): Result<readonly string[]> {
  return readVerifiedContent(transaction, snapshot, ({ entries }) => workshopScriptEntryIds(entries));
}

function readSubmissionScripts(
  transaction: WorkshopDatabaseTransaction,
  snapshot: SubmissionSnapshot,
): Result<readonly ScriptReviewScriptSource[]> {
  return readVerifiedContent(transaction, snapshot, ({ entries }) => workshopScriptEntrySources(entries));
}

function readSubmissionReviewSubject(
  transaction: WorkshopDatabaseTransaction,
  snapshot: SubmissionSnapshot,
): Result<ScriptReviewSubject> {
  return readVerifiedContent(transaction, snapshot, ({ summary, readme, entries }) => Object.freeze({
    summary,
    readme,
    scripts: Object.freeze(workshopScriptEntryIds(entries).map((entryId) => {
      const { content } = entries[entryId] as ScriptSubjectEntry;
      return Object.freeze({
        entryId,
        name: content.name,
        enabled: content.enabled,
        info: content.info,
        content: content.content,
        buttons: content.button,
        data: content.data,
      });
    })),
  }));
}

/** How an attempt was started: the initial analysis, or an administrator's retry. */
type AttemptInitiation =
  | Readonly<{ reason: 'initial' }>
  | Readonly<{ reason: 'retry'; initiatedByProfileId: string; bypassedToolStages: readonly ScriptReviewToolStage[] }>;

async function insertAttempt(
  transaction: WorkshopDatabaseTransaction,
  record: AdmitScriptReviewAttemptRecord,
  packageRecordId: string,
  initiation: AttemptInitiation,
): Result<AdmitScriptReviewAttemptResult> {
  const [inserted] = await transaction.insert(workshopScriptReviewAttempts).values({
    attemptId: record.attemptId,
    submissionId: record.submissionId,
    packageRecordId,
    snapshotHash: record.expectedSnapshotHash,
    reason: initiation.reason,
    status: 'pending',
    reviewConfigurationId: record.reviewConfigurationId,
    agentBypassThreshold: record.agentBypassThreshold,
    ...(initiation.reason === 'retry' ? {
      initiatedByProfileId: initiation.initiatedByProfileId,
      bypassedToolStages: [...initiation.bypassedToolStages],
    } : {}),
  }).returning();
  if (!inserted) throw new Error('Script Review attempt admission returned no row');
  return admitted(inserted, true);
}

async function admitInitialAttempt(
  transaction: WorkshopDatabaseTransaction,
  record: AdmitScriptReviewAttemptRecord,
): Result<AdmitScriptReviewAttemptResult> {
  const locked = await lockSubmittedSnapshot(transaction, record);
  if (!locked.ok) return locked;
  const byId = await lockAttempt(transaction, record.attemptId);
  if (byId && (byId.submissionId !== record.submissionId || byId.reason !== 'initial')) {
    return failure('state_conflict');
  }
  // One initial analysis per committed submission, whichever identity admitted it first.
  const [initial] = (await submissionAttempts(transaction, record.submissionId).for('update'))
    .filter(({ reason }) => reason === 'initial');
  if (initial) {
    return sameConfiguration(initial, record) ? admitted(initial, false) : failure('state_conflict');
  }
  return insertAttempt(transaction, record, locked.value, { reason: 'initial' });
}

function sameStages(row: AttemptRow, stages: readonly ScriptReviewToolStage[]): boolean {
  const recorded = row.bypassedToolStages;
  return recorded !== null
    && recorded.length === stages.length
    && recorded.every((stage, index) => stage === stages[index]);
}

async function admitRetryAttempt(
  transaction: WorkshopDatabaseTransaction,
  record: AdmitScriptReviewRetryRecord,
): Result<AdmitScriptReviewAttemptResult> {
  const locked = await lockSubmittedSnapshot(transaction, record);
  if (!locked.ok) return locked;
  const byId = await lockAttempt(transaction, record.attemptId);
  if (byId) {
    return byId.submissionId === record.submissionId
      && byId.reason === 'retry'
      && sameConfiguration(byId, record)
      && byId.initiatedByProfileId === record.initiatedByProfileId
      && sameStages(byId, record.bypassedToolStages)
      ? admitted(byId, false)
      : failure('state_conflict');
  }
  // The administrator retries the failure they saw; any later attempt supersedes it.
  const attempts = await submissionAttempts(transaction, record.submissionId).for('update');
  if (
    attempts.at(-1)?.attemptId !== record.afterAttemptId
    || attempts.some(({ status }) => status !== 'failed')
  ) {
    return failure('state_conflict');
  }
  return insertAttempt(transaction, record, locked.value, {
    reason: 'retry',
    initiatedByProfileId: record.initiatedByProfileId,
    bypassedToolStages: record.bypassedToolStages,
  });
}

async function startAttempt(
  transaction: WorkshopDatabaseTransaction,
  run: ScriptReviewAnalysisRun,
): Result<ScriptReviewAttempt> {
  const row = await lockAttempt(transaction, run.attemptId);
  if (!row) return failure('not_found');
  if (row.status === 'running') {
    return row.workflowRunId === run.workflowRunId
      ? decode(() => projectAttempt(row))
      : failure('state_conflict');
  }
  // The Workflow may start before dispatch acknowledges it; either records the same run.
  if (row.status !== 'pending' || (row.workflowRunId ?? run.workflowRunId) !== run.workflowRunId) {
    return failure('state_conflict');
  }
  const [started] = await transaction.update(workshopScriptReviewAttempts)
    .set({ status: 'running', workflowRunId: run.workflowRunId })
    .where(eq(workshopScriptReviewAttempts.attemptId, run.attemptId))
    .returning();
  return decode(() => projectAttempt(started!));
}

async function settleAttempt(
  transaction: WorkshopDatabaseTransaction,
  record: SettleScriptReviewAttemptRecord,
): Result<ScriptReviewAttempt> {
  const row = await lockAttempt(transaction, record.attemptId);
  if (!row) return failure('not_found');
  // Only the Workflow run that owns the attempt settles it.
  if (row.workflowRunId !== record.workflowRunId) return failure('state_conflict');
  const failureEnvelope = record.status === 'failed'
    ? scriptReviewFailureCodec.encode(record.failure)
    : null;
  const settlement = {
    status: record.status,
    reportPathname: record.report?.pathname ?? null,
    reportSha256: record.report?.sha256 ?? null,
    reportByteLength: record.report?.byteLength ?? null,
    reportEtag: record.report?.etag ?? null,
    failureHash: failureEnvelope === null ? null : canonicalJsonSha256(failureEnvelope),
  } as const;
  if (scriptReviewAttemptSettled(row.status)) {
    // A redelivered settlement may replay exactly; settled history is never rewritten.
    const replay = Object.entries(settlement)
      .every(([column, value]) => row[column as keyof typeof settlement] === value);
    return replay ? decode(() => projectAttempt(row)) : failure('state_conflict');
  }
  if (record.status === 'completed' && row.status !== 'running') return failure('state_conflict');
  const [settled] = await transaction.update(workshopScriptReviewAttempts)
    .set({ ...settlement, failureEnvelope })
    .where(eq(workshopScriptReviewAttempts.attemptId, record.attemptId))
    .returning();
  return decode(() => projectAttempt(settled!));
}

async function readAttempt(
  transaction: WorkshopDatabaseTransaction,
  attemptId: string,
): Result<ScriptReviewAttempt> {
  const [row] = await transaction.select().from(workshopScriptReviewAttempts)
    .where(eq(workshopScriptReviewAttempts.attemptId, attemptId));
  return row ? decode(() => projectAttempt(row)) : failure('not_found');
}

async function listSubmissionAttempts(
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
): Result<readonly ScriptReviewAttempt[]> {
  const rows = await submissionAttempts(transaction, submissionId);
  return decode(() => Object.freeze(rows.map(projectAttempt)));
}

export function createDrizzleScriptReviewAttemptPersistence():
ScriptReviewAttemptPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    readSubmissionScriptEntryIds,
    readSubmissionScripts,
    readSubmissionReviewSubject,
    admitInitialAttempt,
    admitRetryAttempt,
    startAttempt,
    settleAttempt,
    readAttempt,
    listSubmissionAttempts,
  });
}
