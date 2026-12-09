import * as Clock from 'effect/Clock';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';

import { failed, type OperationContext } from '@daoyuan/cli/operation';
import { createOperatorClient, resolveOperatorCredential, type OperatorClient } from '@daoyuan/cli/operator';
import type { Target } from '@daoyuan/cli/target';

import { contentDigest, sameContent, type LocalRegexArtifact } from '../creator/artifact';
import {
  submitReviewDecision,
  readDraftEntry,
  readPublication,
  readSubmission,
  readValidationRun,
  startValidationRun,
  submitDraft,
  updateRegexEntry,
  type DraftEditor,
  type DraftEntry,
  type PublicationStatus,
  type SubmissionDetail,
  type ValidationRun,
} from './client';
import { runWait, WaitTimedOut, type Waiting } from '../../kernel/waiting';

/**
 * Workshop operations shared by the granular commands and `creator release`: each reads the current Workshop state first, so a rerun
 * resumes from what the server already recorded instead of repeating writes.
 */
const POLL_INTERVAL_MS = 5_000;

export function requireRevision(editor: DraftEditor, revision: number, target: Target): void {
  if (editor.draft.revision !== revision) {
    throw failed(`Draft ${editor.draft.draftId} is at revision ${editor.draft.revision}, not ${revision}`, {
      debug: { operation: 'workshop.draft.get', input: { target, draft: editor.draft.draftId } },
    });
  }
}

/** Resolves the operator credential as its own step and returns a client for the target. */
export async function operatorClient(target: Target, context: OperationContext): Promise<OperatorClient> {
  const credential = await context.steps.run('resolve-credential', () => resolveOperatorCredential(target, context.environment));
  return createOperatorClient(target, credential, context.signal);
}

export type WaitOptions = Waiting & Readonly<{ timeoutMs: number }>;

/**
 * Polls `read` every `POLL_INTERVAL_MS` until `done`, at most `timeoutMs`
 * (the last read falls on the deadline); returns the last value read. The
 * operation's signal interrupts the wait.
 */
export async function poll<Value>(
  read: () => Promise<Value>,
  done: (value: Value) => boolean,
  options: WaitOptions,
): Promise<Readonly<{ value: Value; settled: boolean }>> {
  return runWait(Effect.gen(function* () {
    const deadline = (yield* Clock.currentTimeMillis) + options.timeoutMs;
    const value = yield* Effect.tryPromise({ try: read, catch: (cause) => cause }).pipe(Effect.repeat(
      Schedule.spaced(POLL_INTERVAL_MS).pipe(
        Schedule.setInputType<Value>(),
        Schedule.while(({ input, now }) => !done(input) && now < deadline),
        Schedule.modifyDelay(({ now, duration }) => Effect.succeed(Math.min(Duration.toMillis(duration), deadline - now))),
        Schedule.passthrough,
      ),
    ));
    return { value, settled: done(value) };
  }).pipe(Effect.withSpan('ops-cli.workshop.poll')), options);
}

function timedOut(waitedFor: string, timeoutMs: number, message: string) {
  return failed(message, { cause: new WaitTimedOut({ waitedFor, timeoutMs, message }) });
}

// Draft entry

export type EntryComparison = Readonly<{
  revision: number;
  savedDigest: string;
  localDigest: string;
  /** The saved content already equals the artifact. */
  matches: boolean;
}>;

export function compareEntry(entry: DraftEntry, artifact: LocalRegexArtifact): EntryComparison {
  if (entry.entry.type !== 'regex') {
    throw failed(`Draft entry ${entry.entryId} is a ${entry.entry.type} entry, not a Regex`);
  }
  return {
    revision: entry.revision,
    savedDigest: contentDigest(entry.entry.content),
    localDigest: artifact.digest,
    matches: sameContent(entry.entry.content, artifact.content),
  };
}

/** Saves the artifact at the read revision, then reads the entry back and requires the exact content. */
export async function saveEntry(
  client: OperatorClient,
  address: Readonly<{ draftId: string; entryId: string }>,
  revision: number,
  artifact: LocalRegexArtifact,
): Promise<Readonly<{ revision: number; changed: boolean; savedDigest: string }>> {
  const saved = await updateRegexEntry(client, { ...address, expectedRevision: revision, content: artifact.content });
  const readback = await readDraftEntry(client, address.draftId, address.entryId);
  const comparison = compareEntry(readback, artifact);
  if (!comparison.matches) {
    throw failed(`The saved entry ${address.entryId} differs from ${artifact.path} (saved ${comparison.savedDigest}, local ${artifact.digest})`);
  }
  return { revision: saved.revision, changed: saved.changed, savedDigest: comparison.savedDigest };
}

// Validation

/** The draft facts every Creator command reports. */
export function describeDraft(editor: DraftEditor) {
  return {
    draftId: editor.draft.draftId,
    revision: editor.draft.revision,
    frozen: editor.draft.frozen,
    stage: editor.stage,
    package: { packageRecordId: editor.package.packageRecordId, packageId: editor.package.packageId, slug: editor.package.slug },
    validation: editor.validation === null ? null : describeRun(editor.validation),
    submission: editor.submission,
    publication: editor.publication === null
      ? null
      : { releasePublicationId: editor.publication.releasePublicationId, version: editor.publication.version, status: editor.publication.status },
    permissions: editor.permissions,
  };
}

export function describeRun(run: ValidationRun | NonNullable<DraftEditor['validation']>) {
  return {
    runId: run.validationRunId,
    status: run.status,
    revision: run.revision,
    rulesetVersion: run.rulesetVersion,
    isStale: run.isStale,
    canSubmit: run.canSubmit,
    ...(run.status === 'completed' ? { summary: run.summary } : {}),
    ...(run.status === 'failed' ? { failure: run.failure } : {}),
  };
}

/** Starts or reuses the revision's gate run and waits for it; only a passing gate returns. */
export async function validateRevision(
  client: OperatorClient,
  draftId: string,
  revision: number,
  options: WaitOptions,
): Promise<ValidationRun> {
  const started = await startValidationRun(client, draftId, revision);
  const { value: run, settled } = started.status === 'queued' || started.status === 'running'
    ? await poll(() => readValidationRun(client, started.validationRunId), (current) => (
      current.status === 'completed' || current.status === 'failed'
    ), options)
    : { value: started, settled: true };
  if (!settled) {
    throw timedOut(`validation run ${run.validationRunId}`, options.timeoutMs, `Validation run ${run.validationRunId} is still ${run.status} after ${options.timeoutMs / 1000}s`);
  }
  if (run.status === 'failed') throw failed(`Validation run ${run.validationRunId} failed: ${run.failure.code}`);
  if (run.status === 'completed' && run.summary.gate !== 'passed') {
    throw failed(`Validation run ${run.validationRunId} blocks submission with ${run.summary.errorCount} errors`);
  }
  return run;
}

// Submission

/** Submits a revision; any outcome other than `submitted` fails with its validation state. */
export async function submitRevision(client: OperatorClient, draftId: string, revision: number) {
  const outcome = await submitDraft(client, draftId, revision);
  if (outcome.outcome !== 'submitted') {
    throw failed(`Submission of revision ${revision} returned ${outcome.outcome} (validation run ${outcome.validation.validationRunId} is ${outcome.validation.status})`);
  }
  return {
    submissionId: outcome.submission.submissionId,
    version: outcome.submission.version,
    changed: outcome.submission.changed,
    runId: outcome.validation.validationRunId,
  };
}

// Review

export function describeSubmission(detail: SubmissionDetail) {
  const decision = detail.decision;
  return {
    submissionId: detail.submission.submissionId,
    packageId: detail.submission.packageId,
    version: detail.submission.version,
    submittedAt: detail.submission.submittedAt,
    validation: { rulesetVersion: detail.validation.rulesetVersion, summary: detail.validation.summary, findingCount: detail.validation.findingCount },
    decision: decision === null
      ? null
      : decision.outcome === 'approved'
        ? { outcome: decision.outcome, decidedAt: decision.decidedAt, releasePublicationId: decision.releasePublication.releasePublicationId, publicationStatus: decision.releasePublication.status }
        : { outcome: decision.outcome, decidedAt: decision.decidedAt, reason: decision.reason },
  };
}

/** The publication an approval created, or null when the submission is undecided. A rejection fails. */
export function approvedPublication(detail: SubmissionDetail): string | null {
  if (detail.decision === null) return null;
  if (detail.decision.outcome !== 'approved') {
    throw failed(`Submission ${detail.submission.submissionId} was rejected: ${detail.decision.reason}`);
  }
  return detail.decision.releasePublication.releasePublicationId;
}

/** Approves an undecided submission, or returns the existing approval's publication. */
export async function approve(
  client: OperatorClient,
  submissionId: string,
  note: string | null,
): Promise<Readonly<{ releasePublicationId: string; changed: boolean }>> {
  const detail = await readSubmission(client, submissionId);
  const existing = approvedPublication(detail);
  if (existing !== null) return { releasePublicationId: existing, changed: false };
  const { changed, decision } = await submitReviewDecision(client, {
    submissionId, mutationToken: detail.mutationToken, action: 'approve', note,
  });
  if (decision.outcome !== 'approved') throw failed(`Submission ${submissionId} is ${decision.outcome}, not approved`);
  return { releasePublicationId: decision.releasePublication.releasePublicationId, changed };
}

// Publication

export function describePublication(publication: PublicationStatus) {
  const last = publication.attempts.at(-1);
  return {
    releasePublicationId: publication.releasePublicationId,
    status: publication.status,
    packageId: publication.packageId,
    version: publication.version,
    releaseId: publication.releaseId,
    attemptCount: publication.attemptCount,
    canRetry: publication.canRetry,
    ...(last?.status === 'failed' ? { failure: last.failure } : {}),
  };
}

/** Waits for a terminal publication; only `succeeded` returns. */
export async function waitForPublication(
  client: OperatorClient,
  releasePublicationId: string,
  options: WaitOptions,
): Promise<PublicationStatus> {
  const { value, settled } = await poll(
    () => readPublication(client, releasePublicationId),
    (publication) => publication.status === 'succeeded' || publication.status === 'failed',
    options,
  );
  if (!settled) {
    throw timedOut(`publication ${releasePublicationId}`, options.timeoutMs, `Publication ${releasePublicationId} is still ${value.status} after ${options.timeoutMs / 1000}s`);
  }
  if (value.status === 'failed') {
    const last = value.attempts.at(-1);
    throw failed(`Publication ${releasePublicationId} failed${last?.failure ? `: ${last.failure.code}` : ''}`);
  }
  return value;
}
