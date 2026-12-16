import 'server-only';

import { and, asc, eq } from 'drizzle-orm';

import type { WorkshopDatabase, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  isWorkshopReplacementEntry,
  workshopScriptEntryIds,
  workshopScriptEntrySources,
} from '@daoyuan/domain/entry-content/facts';
import { submissionContentCodec } from '@daoyuan/domain/submission/content';
import {
  frozenRecordIdentityMatches,
  verifyLegacyEntryContentRecord,
} from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  isWorkshopEntryResourceReference,
  materializeWorkshopEntries,
  type EntryContentResolver,
} from '@daoyuan/domain/entry-content/resource';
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
  scriptReviewWorkflowRunId,
  type ScriptReviewToolStage,
} from '@daoyuan/script-review/domain/attempt';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { promiseFunction, portStep } from '@daoyuan/effect-kit/ports';

import type {
  AdmitScriptReviewAttemptRecord,
  AdmitScriptReviewAttemptResult,
  AdmitScriptReviewRetryRecord,
  ScriptReviewAnalysisRun,
  ScriptReviewAttempt,
  ScriptReviewAttemptPersistence,
  ScriptReviewDeferredRead,
  ScriptReviewPersistenceFailureCode,
  ScriptReviewPersistenceResult,
  ScriptReviewReplacementOriginalReader,
  ScriptReviewScriptSource,
  ScriptReviewSubject,
  SettleScriptReviewAttemptRecord,
} from './persistence';
import {
  readScriptReviewReplacementBodies,
  type ScriptReviewScriptBody,
} from './replacement-sources';

type AttemptRow = typeof workshopScriptReviewAttempts.$inferSelect;
type Result<Value> = Effect.fn.Return<ScriptReviewPersistenceResult<Value>, unknown>;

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

const lockAttempt = Effect.fn('script-review.lock-attempt')(function* (
  transaction: WorkshopDatabaseTransaction,
  attemptId: string,
): Effect.fn.Return<AttemptRow | undefined, unknown> {
  const [row] = yield* portStep(() => transaction.select().from(workshopScriptReviewAttempts)
    .where(eq(workshopScriptReviewAttempts.attemptId, attemptId))
    .for('update'));
  return row;
});

function submissionAttempts(transaction: WorkshopDatabaseTransaction, submissionId: string) {
  return transaction.select().from(workshopScriptReviewAttempts)
    .where(eq(workshopScriptReviewAttempts.submissionId, submissionId))
    .orderBy(asc(workshopScriptReviewAttempts.createdAt), asc(workshopScriptReviewAttempts.attemptId));
}

/**
 * Serializes admissions per submission (submission before attempts, per the
 * Workshop lock order) and proves the expected submitted snapshot.
 */
const lockSubmittedSnapshot = Effect.fn('script-review.lock-submitted-snapshot')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: AdmitScriptReviewAttemptRecord,
): Result<string> {
  const [submission] = yield* portStep(() => transaction.select({
    submissionId: workshopSubmissions.submissionId,
  }).from(workshopSubmissions)
    .where(eq(workshopSubmissions.submissionId, record.submissionId))
    .for('no key update'));
  if (!submission) return failure('not_found');
  const [lineage] = yield* portStep(() => transaction.select({
    packageRecordId: workshopSubmissionLineage.packageRecordId,
    snapshotHash: workshopSubmissionLineage.snapshotHash,
  }).from(workshopSubmissionLineage)
    .where(eq(workshopSubmissionLineage.submissionId, record.submissionId)));
  if (!lineage) return failure('data_integrity');
  if (lineage.snapshotHash !== record.expectedSnapshotHash) return failure('snapshot_mismatch');
  return Object.freeze({ ok: true, value: lineage.packageRecordId });
});

type SubmissionSnapshot = Pick<AdmitScriptReviewAttemptRecord, 'submissionId' | 'expectedSnapshotHash'>;
type SubmissionContent = ReturnType<typeof submissionContentCodec.decode>['data'];
type ScriptSubjectEntry = Readonly<{ type: 'script'; content: ScriptReviewScriptBody }>;
type VerifiedSubmissionContent = Readonly<{
  packageRecordId: string;
  content: SubmissionContent;
  stored: Readonly<{ envelope: unknown; sha256: string; payloadBytes: number }>;
}>;

/** The submitted snapshot's frozen content, verified against its recorded identity. */
const readVerifiedContent = Effect.fn('script-review.read-verified-content')(function* (
  transaction: WorkshopDatabaseTransaction,
  snapshot: SubmissionSnapshot,
): Result<VerifiedSubmissionContent> {
  const [lineage] = yield* portStep(() => transaction.select({
    packageRecordId: workshopSubmissionLineage.packageRecordId,
    snapshotHash: workshopSubmissionLineage.snapshotHash,
    contentEnvelope: workshopSubmissionLineage.contentEnvelope,
    contentHash: workshopSubmissionLineage.contentHash,
    payloadBytes: workshopSubmissionLineage.payloadBytes,
  }).from(workshopSubmissionLineage)
    .where(eq(workshopSubmissionLineage.submissionId, snapshot.submissionId)));
  if (!lineage) return failure('not_found');
  if (lineage.snapshotHash !== snapshot.expectedSnapshotHash) return failure('snapshot_mismatch');
  return decode(() => {
    if (lineage.payloadBytes === null || !frozenRecordIdentityMatches(
      lineage.contentEnvelope,
      canonicalJsonIdentity(lineage.contentEnvelope),
      { sha256: lineage.contentHash, payloadBytes: lineage.payloadBytes },
    )) {
      throw new Error('Frozen submission content does not match its recorded identity');
    }
    return Object.freeze({
      packageRecordId: lineage.packageRecordId,
      content: submissionContentCodec.decode(lineage.contentEnvelope).data,
      stored: { envelope: lineage.contentEnvelope, sha256: lineage.contentHash, payloadBytes: lineage.payloadBytes },
    });
  });
});

const readSubmissionScriptEntryIds = Effect.fn('script-review.read-submission-script-entry-ids')(function* (
  transaction: WorkshopDatabaseTransaction,
  snapshot: SubmissionSnapshot,
): Result<readonly string[]> {
  const read = yield* readVerifiedContent(transaction, snapshot);
  return read.ok ? decode(() => workshopScriptEntryIds(read.value.content.entries)) : read;
});

type EntryContentResolverFactory = (packageRecordId: string) => EntryContentResolver;

const readSubmissionScriptNames = Effect.fn('script-review.read-submission-script-names')(function* (
  transaction: WorkshopDatabaseTransaction,
  snapshot: SubmissionSnapshot,
): Result<Readonly<Record<string, string>>> {
  const read = yield* readVerifiedContent(transaction, snapshot);
  if (!read.ok) return read;
  const { entries } = read.value.content;
  // A replacement's name is its target's, which only its original holds; the report labels it by entry ID.
  return decode(() => Object.freeze(Object.fromEntries(workshopScriptEntryIds(entries).flatMap((entryId) => {
    const entry = entries[entryId]!;
    if (isWorkshopReplacementEntry(entry)) return [];
    return [[entryId, isWorkshopEntryResourceReference(entry) ? entry.name : (entry as unknown as ScriptSubjectEntry).content.name]];
  }))));
});

/**
 * Every script entry, by entry ID: an added script materialized from its
 * resource, a replacement as submitted, and each replacement's patched body.
 */
type SubmittedScriptEntries = Readonly<{
  content: SubmissionContent;
  scripts: Readonly<Record<string, ScriptSubjectEntry | Readonly<{ type: 'script'; operation: 'replace' }>>>;
  patched: Readonly<Record<string, ScriptReviewScriptBody>>;
}>;

type ScriptSourceReaders = Readonly<{
  entryContent: EntryContentResolverFactory | undefined;
  replacementOriginals: (() => ScriptReviewReplacementOriginalReader) | undefined;
}>;

/**
 * Added script entries are resource references; the deferred read fetches and
 * verifies their code from the submission's own resources after the
 * transaction. A script replacement is read as its target's published original
 * with the patch applied. Other entries are not read.
 */
const openSubmittedScriptEntries = Effect.fn('script-review.open-submitted-script-entries')(function* (
  transaction: WorkshopDatabaseTransaction,
  snapshot: SubmissionSnapshot,
  readers: ScriptSourceReaders,
): Result<ScriptReviewDeferredRead<SubmittedScriptEntries>> {
  const read = yield* readVerifiedContent(transaction, snapshot);
  if (!read.ok) return read;
  const { content, packageRecordId, stored } = read.value;
  return Object.freeze({
    ok: true,
    value: promiseFunction(() => readSubmittedScriptEntries(snapshot.submissionId, content, packageRecordId, stored, readers)),
  });
});

const readSubmittedScriptEntries = Effect.fn('script-review.read-submitted-script-entries')(function* (
  submissionId: string,
  content: SubmissionContent,
  packageRecordId: string,
  stored: VerifiedSubmissionContent['stored'],
  readers: ScriptSourceReaders,
): Result<SubmittedScriptEntries> {
  const scriptIds = workshopScriptEntryIds(content.entries);
  const replacementIds = scriptIds.filter((entryId) => isWorkshopReplacementEntry(content.entries[entryId]!));
  const addedEntries = Object.fromEntries(scriptIds
    .filter((entryId) => !replacementIds.includes(entryId))
    .map((entryId) => [entryId, content.entries[entryId]!]));
  const replacements = Object.fromEntries(replacementIds.map((entryId) => [entryId, content.entries[entryId]!]));
  if (scriptIds.length === 0) return Object.freeze({ ok: true, value: { content, scripts: {}, patched: {} } });

  let added: Readonly<Record<string, ScriptSubjectEntry>> = {};
  if (Object.keys(addedEntries).length > 0) {
    const { entryContent } = readers;
    if (!entryContent) return failure('data_integrity', new Error('Script Review cannot read entry content resources'));
    const materialized = yield* Effect.gen(function* (): Result<Readonly<Record<string, ScriptSubjectEntry>>> {
      const resolver = entryContent(packageRecordId);
      if (!(yield* portStep(() => verifyLegacyEntryContentRecord(stored.envelope, stored, resolver, canonicalJsonIdentity)))) {
        return failure('data_integrity', new Error('Frozen submission content does not match its recorded identity'));
      }
      const scripts = yield* portStep(() => materializeWorkshopEntries(addedEntries, content.contentVersion, resolver));
      return Object.freeze({ ok: true, value: scripts as Readonly<Record<string, ScriptSubjectEntry>> });
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch((cause) => Effect.succeed(failure<Readonly<Record<string, ScriptSubjectEntry>>>('data_integrity', cause))),
    );
    if (!materialized.ok) return materialized;
    added = materialized.value;
  }

  const patched = yield* readScriptReviewReplacementBodies(submissionId, content, readers.replacementOriginals?.()).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.catch((cause) => Effect.succeed(failure<Readonly<Record<string, ScriptReviewScriptBody>>>('data_integrity', cause))),
  );
  if (!patched.ok) return patched;
  return Object.freeze({
    ok: true,
    value: {
      content,
      scripts: { ...added, ...replacements } as SubmittedScriptEntries['scripts'],
      patched: patched.value,
    },
  });
});

/** A script entry's reviewed body: its own, or a replacement's patched target. */
function reviewedScriptBody(submitted: SubmittedScriptEntries, entryId: string): ScriptReviewScriptBody {
  const entry = submitted.scripts[entryId]!;
  if (!isWorkshopReplacementEntry(entry)) return (entry as ScriptSubjectEntry).content;
  const body = submitted.patched[entryId];
  if (body === undefined) throw new Error(`Script replacement ${entryId} has no patched body`);
  return body;
}

function readSubmissionScripts(readers: ScriptSourceReaders) {
  return Effect.fn('script-review.read-submission-scripts')(function* (
    transaction: WorkshopDatabaseTransaction,
    snapshot: SubmissionSnapshot,
  ): Result<ScriptReviewDeferredRead<readonly ScriptReviewScriptSource[]>> {
    const opened = yield* openSubmittedScriptEntries(transaction, snapshot, readers);
    if (!opened.ok) return opened;
    return Object.freeze({
      ok: true,
      value: promiseFunction(Effect.fn('script-review.read-submission-script-sources')(function* (): Result<readonly ScriptReviewScriptSource[]> {
        const read = yield* portStep(() => opened.value());
        if (!read.ok) return read;
        const submitted = read.value;
        return decode(() => workshopScriptEntrySources(
          submitted.scripts as Parameters<typeof workshopScriptEntrySources>[0],
          (entryId) => reviewedScriptBody(submitted, entryId).content,
        ));
      })),
    });
  });
}

function readSubmissionReviewSubject(readers: ScriptSourceReaders) {
  return Effect.fn('script-review.read-submission-review-subject')(function* (
    transaction: WorkshopDatabaseTransaction,
    snapshot: SubmissionSnapshot,
  ): Result<ScriptReviewDeferredRead<ScriptReviewSubject>> {
    const opened = yield* openSubmittedScriptEntries(transaction, snapshot, readers);
    if (!opened.ok) return opened;
    return Object.freeze({ ok: true, value: promiseFunction(() => readReviewSubject(opened.value)) });
  });
}

const readReviewSubject = Effect.fn('script-review.read-review-subject')(function* (read: ScriptReviewDeferredRead<SubmittedScriptEntries>): Result<ScriptReviewSubject> {
  const submitted = yield* portStep(() => read());
  if (!submitted.ok) return submitted;
  const { content: { summary, readme }, scripts } = submitted.value;
  return decode(() => Object.freeze({
    summary,
    readme,
    scripts: Object.freeze(Object.keys(scripts).sort().map((entryId) => {
      const content = reviewedScriptBody(submitted.value, entryId);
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
});

/** How an attempt was started: the initial analysis, or an administrator's retry. */
type AttemptInitiation =
  | Readonly<{ reason: 'initial' }>
  | Readonly<{ reason: 'retry'; initiatedByProfileId: string; bypassedToolStages: readonly ScriptReviewToolStage[] }>;

const insertAttempt = Effect.fn('script-review.insert-attempt')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: AdmitScriptReviewAttemptRecord,
  packageRecordId: string,
  initiation: AttemptInitiation,
): Result<AdmitScriptReviewAttemptResult> {
  const [inserted] = yield* portStep(() => transaction.insert(workshopScriptReviewAttempts).values({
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
  }).returning());
  if (!inserted) return yield* Effect.fail(new Error('Script Review attempt admission returned no row'));
  return admitted(inserted, true);
});

const admitInitialAttempt = Effect.fn('script-review.admit-initial-attempt')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: AdmitScriptReviewAttemptRecord,
): Result<AdmitScriptReviewAttemptResult> {
  const locked = yield* lockSubmittedSnapshot(transaction, record);
  if (!locked.ok) return locked;
  const byId = yield* lockAttempt(transaction, record.attemptId);
  if (byId && (byId.submissionId !== record.submissionId || byId.reason !== 'initial')) {
    return failure('state_conflict');
  }
  // One initial analysis per committed submission, whichever identity admitted it first.
  const [initial] = (yield* portStep(() => submissionAttempts(transaction, record.submissionId).for('update')))
    .filter(({ reason }) => reason === 'initial');
  if (initial) {
    return sameConfiguration(initial, record) ? admitted(initial, false) : failure('state_conflict');
  }
  return yield* insertAttempt(transaction, record, locked.value, { reason: 'initial' });
});

function sameStages(row: AttemptRow, stages: readonly ScriptReviewToolStage[]): boolean {
  const recorded = row.bypassedToolStages;
  return recorded !== null
    && recorded.length === stages.length
    && recorded.every((stage, index) => stage === stages[index]);
}

const admitRetryAttempt = Effect.fn('script-review.admit-retry-attempt')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: AdmitScriptReviewRetryRecord,
): Result<AdmitScriptReviewAttemptResult> {
  const locked = yield* lockSubmittedSnapshot(transaction, record);
  if (!locked.ok) return locked;
  const byId = yield* lockAttempt(transaction, record.attemptId);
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
  const attempts = yield* portStep(() => submissionAttempts(transaction, record.submissionId).for('update'));
  if (
    attempts.at(-1)?.attemptId !== record.afterAttemptId
    || attempts.some(({ status }) => status !== 'failed')
  ) {
    return failure('state_conflict');
  }
  return yield* insertAttempt(transaction, record, locked.value, {
    reason: 'retry',
    initiatedByProfileId: record.initiatedByProfileId,
    bypassedToolStages: record.bypassedToolStages,
  });
});

const startAttempt = Effect.fn('script-review.start-attempt')(function* (
  transaction: WorkshopDatabaseTransaction,
  run: ScriptReviewAnalysisRun,
): Result<ScriptReviewAttempt> {
  if (run.workflowRunId !== scriptReviewWorkflowRunId(run.attemptId)) return failure('state_conflict');
  const row = yield* lockAttempt(transaction, run.attemptId);
  if (!row) return failure('not_found');
  if (row.status === 'running') return decode(() => projectAttempt(row));
  if (row.status !== 'pending') return failure('state_conflict');
  const [started] = yield* portStep(() => transaction.update(workshopScriptReviewAttempts)
    .set({ status: 'running' })
    .where(eq(workshopScriptReviewAttempts.attemptId, run.attemptId))
    .returning());
  return decode(() => projectAttempt(started!));
});

const settleAttempt = Effect.fn('script-review.settle-attempt')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: SettleScriptReviewAttemptRecord,
): Result<ScriptReviewAttempt> {
  if (record.workflowRunId !== scriptReviewWorkflowRunId(record.attemptId)) return failure('state_conflict');
  const row = yield* lockAttempt(transaction, record.attemptId);
  if (!row) return failure('not_found');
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
  const [settled] = yield* portStep(() => transaction.update(workshopScriptReviewAttempts)
    .set({ ...settlement, failureEnvelope })
    .where(eq(workshopScriptReviewAttempts.attemptId, record.attemptId))
    .returning());
  return decode(() => projectAttempt(settled!));
});

/** The submission's unique active attempt must still be pending before startup. */
export function isScriptReviewAttemptPending(
  database: WorkshopDatabase,
  attemptId: string,
): Promise<boolean> {
  return runPromise(Effect.gen(function* () {
    const [row] = yield* portStep(() => database.select({ attemptId: workshopScriptReviewAttempts.attemptId })
      .from(workshopScriptReviewAttempts)
      .where(and(
        eq(workshopScriptReviewAttempts.attemptId, attemptId),
        eq(workshopScriptReviewAttempts.status, 'pending'),
      )));
    return row !== undefined;
  }));
}

const readAttempt = Effect.fn('script-review.read-attempt')(function* (
  transaction: WorkshopDatabaseTransaction,
  attemptId: string,
): Result<ScriptReviewAttempt> {
  const [row] = yield* portStep(() => transaction.select().from(workshopScriptReviewAttempts)
    .where(eq(workshopScriptReviewAttempts.attemptId, attemptId)));
  return row ? decode(() => projectAttempt(row)) : failure('not_found');
});

const listSubmissionAttempts = Effect.fn('script-review.list-submission-attempts')(function* (
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
): Result<readonly ScriptReviewAttempt[]> {
  const rows = yield* portStep(() => submissionAttempts(transaction, submissionId));
  return decode(() => Object.freeze(rows.map(projectAttempt)));
});

/**
 * `entryContent` resolves a package's private Regex/script resources and
 * `replacementOriginals` the published originals that script replacements
 * patch. Only the source and subject reads use them; paths that read script
 * entry IDs or names do not need them. Without `replacementOriginals` a
 * submission with a script replacement fails its source reads closed.
 */
export function createDrizzleScriptReviewAttemptPersistence(options: Readonly<{
  entryContent?: EntryContentResolverFactory;
  replacementOriginals?: () => ScriptReviewReplacementOriginalReader;
}> = {}): ScriptReviewAttemptPersistence<WorkshopDatabaseTransaction> {
  const readers: ScriptSourceReaders = {
    entryContent: options.entryContent,
    replacementOriginals: options.replacementOriginals,
  };
  return Object.freeze({
    readSubmissionScriptEntryIds: promiseFunction(readSubmissionScriptEntryIds),
    readSubmissionScriptNames: promiseFunction(readSubmissionScriptNames),
    readSubmissionScripts: promiseFunction(readSubmissionScripts(readers)),
    readSubmissionReviewSubject: promiseFunction(readSubmissionReviewSubject(readers)),
    admitInitialAttempt: promiseFunction(admitInitialAttempt),
    admitRetryAttempt: promiseFunction(admitRetryAttempt),
    startAttempt: promiseFunction(startAttempt),
    settleAttempt: promiseFunction(settleAttempt),
    readAttempt: promiseFunction(readAttempt),
    listSubmissionAttempts: promiseFunction(listSubmissionAttempts),
  });
}
