import * as Clock from 'effect/Clock';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';

import { failed, type OperationReference } from '@daoyuan/cli/operation';
import { untilAborted } from '@daoyuan/effect-kit/dom';

import { defineOperation } from '../../kernel/operation';

import { readRegexArtifact } from './artifact';
import { CREATOR_PUBLICATION_WAIT_MS, CREATOR_SNAPSHOT_WAIT_MS, creatorReleaseContract } from './contract';
import { ReleaseNotListedError, verifyPublishedRegex, type VerifiedRelease } from './release-verification';
import { operatorClient } from '../auth/operator-client';
import {
  approve,
  compareEntry,
  saveEntry,
  submitRevision,
  validateRevision,
  waitForPublication,
} from '../workshop/stages';
import { WORKSHOP_VALIDATION_WAIT_MS } from '../workshop/contract';
import { readDraftEditor, readDraftEntry, readPublication, readSubmission, type PublicationStatus } from '../workshop/client';
import { step } from '../../kernel/step';

const SNAPSHOT_RETRY_MS = 10_000;
/**
 * One release of a built Creator Regex artifact: save → validate → submit →
 * approve → publication → verified download. Every step reads the recorded
 * Workshop state first, so a rerun skips what the target already holds and
 * resumes at the first missing step. Without --apply it only reads. It never
 * builds and never touches the Scripts CDN.
 */
export default defineOperation(creatorReleaseContract, Effect.fn('ops-cli.creator.release')(function* (input, context) {
  const { steps } = context;
  const target = input.target;
  const debug = (operation: string, values: Readonly<Record<string, unknown>>): Readonly<{ debug: OperationReference }> => ({
    debug: { operation, input: { target, ...values } },
  });
  const artifact = yield* step({ steps }, 'read-artifact', readRegexArtifact(context.repositoryRoot, input.artifact));
  const client = yield* operatorClient(target, context);
  const address = { draftId: input.draft, entryId: input.entryId };

  const state = yield* step({ steps }, 'read-draft', Effect.gen(function* () {
    const editor = yield* readDraftEditor(client, input.draft);
    if (editor.stage === 'rejected') {
      return yield* Effect.fail(failed(`Submission ${editor.submission?.submissionId ?? 'of this draft'} was rejected and draft ${input.draft} is frozen; release from a revised draft`));
    }
    const entry = compareEntry((yield* readDraftEntry(client, input.draft, input.entryId)), artifact);
    if (editor.draft.frozen && !entry.matches) {
      return yield* Effect.fail(failed(`Draft ${input.draft} is ${editor.stage} with entry content ${entry.savedDigest}, not the artifact's ${artifact.digest}`));
    }
    return { editor, entry };
  }), debug('creator.draft.get', { draft: input.draft, entryId: input.entryId }));

  const { editor } = state;
  const editable = !editor.draft.frozen;
  let revision = editor.draft.revision;
  let applied = false;
  let runId: string | null = null;
  let submissionId = editable ? null : editor.submission?.submissionId ?? null;
  let releasePublicationId = editable || editor.stage === 'awaiting_review' ? null : editor.publication?.releasePublicationId ?? null;
  let publication: PublicationStatus | null = null;
  let verified: VerifiedRelease | null = null;
  const plan = (step: string) => `Plan only: rerun with --apply to ${step}`;

  if (!editable) {
    steps.skip('update-draft', `The draft is ${editor.stage} with the artifact's content`);
  } else if (state.entry.matches) {
    steps.skip('update-draft', 'The saved entry already equals the artifact');
  } else if (!input.apply) {
    steps.skip('update-draft', plan('save the artifact'));
  } else {
    revision = (yield* step({ steps }, 'update-draft', saveEntry(client, address, revision, artifact), debug('creator.draft.update', {
      draft: input.draft, entryId: input.entryId, artifact: artifact.path,
    }))).revision;
    applied = true;
  }

  if (!editable) {
    steps.skip('validate-draft', `The draft is already ${editor.stage}`);
    steps.skip('submit-draft', `The draft is already ${editor.stage}`);
  } else if (!input.apply) {
    steps.skip('validate-draft', plan(`validate revision ${revision}`));
    steps.skip('submit-draft', plan(`submit revision ${revision}`));
  } else {
    runId = (yield* step({ steps }, 'validate-draft', validateRevision(client, input.draft, revision, {
      timeoutMs: WORKSHOP_VALIDATION_WAIT_MS,
      signal: context.signal,
    }), debug('workshop.draft.validate', { draft: input.draft }))).validationRunId;
    const submitted = yield* step({ steps }, 'submit-draft', submitRevision(client, input.draft, revision), debug('workshop.draft.submit', {
      draft: input.draft, expectedRevision: String(revision),
    }));
    submissionId = submitted.submissionId;
    runId = submitted.runId;
    applied = true;
  }

  if (releasePublicationId !== null) {
    steps.skip('approve-submission', `The submission is already approved (publication ${releasePublicationId})`);
  } else if (submissionId === null || !input.apply) {
    steps.skip('approve-submission', plan(submissionId === null ? 'approve the new submission' : `approve submission ${submissionId}`));
  } else {
    const pendingSubmission = submissionId;
    const approval = yield* step({ steps }, 'approve-submission', readSubmission(client, pendingSubmission).pipe(
      Effect.flatMap((detail) => approve(client, detail, { note: input.note })),
    ), debug('creator.submission.approve', {
      submissionId: pendingSubmission,
    }));
    releasePublicationId = approval.releasePublicationId;
    applied ||= approval.changed;
  }

  if (releasePublicationId === null) {
    steps.skip('wait-publication', 'There is no publication yet');
  } else if (input.apply) {
    const pendingPublication = releasePublicationId;
    publication = yield* step({ steps }, 'wait-publication', waitForPublication(client, pendingPublication, {
      timeoutMs: CREATOR_PUBLICATION_WAIT_MS,
      signal: context.signal,
    }), debug('workshop.publication.wait', { publicationId: pendingPublication }));
  } else {
    const pendingPublication = releasePublicationId;
    const current = yield* step({ steps }, 'read-publication', readPublication(client, pendingPublication), debug('workshop.publication.status', {
      publicationId: pendingPublication,
    }));
    if (current.status === 'succeeded') publication = current;
    steps.skip('wait-publication', current.status === 'succeeded' ? 'The publication already succeeded' : plan(`wait for publication ${pendingPublication} (${current.status})`));
  }

  if (publication === null) {
    steps.skip('verify-release', 'The release is not published yet');
  } else {
    const release = { packageId: publication.packageId, version: publication.version };
    const waitMs = input.apply ? CREATOR_SNAPSHOT_WAIT_MS : 0;
    // A release the snapshot does not list yet is retried until the wait ends; any other failure ends it.
    verified = yield* step({ steps }, 'verify-release', untilAborted(Effect.gen(function* () {
      const deadline = (yield* Clock.currentTimeMillis) + waitMs;
      return yield* verifyPublishedRegex(client, release, artifact, { signal: context.signal, step: (_name, run) => run }).pipe(
        Effect.retry(Schedule.spaced(SNAPSHOT_RETRY_MS).pipe(
          Schedule.setInputType<unknown>(),
          Schedule.while(({ input, now }) => input instanceof ReleaseNotListedError && now < deadline),
          Schedule.modifyDelay(({ now, duration }) => Effect.succeed(Math.min(Duration.toMillis(duration), deadline - now))),
        )),
      );
    }), context.signal).pipe(Effect.withSpan('ops-cli.creator.verify-release')), debug('creator.publication.verify', { package: release.packageId, version: release.version, artifact: artifact.path }));
  }

  return {
    status: 'passed',
    data: {
      target,
      ...address,
      artifact: artifact.path,
      localDigest: artifact.digest,
      applied,
      stage: editor.stage,
      revision,
      runId,
      submissionId,
      releasePublicationId,
      packageId: publication?.packageId ?? editor.package.packageId,
      version: publication?.version ?? null,
      sha256: verified?.sha256 ?? null,
      verified: verified !== null,
      ...(verified === null ? {} : { release: verified }),
    },
  };
}));
