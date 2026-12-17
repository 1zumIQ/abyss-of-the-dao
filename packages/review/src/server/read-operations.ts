import 'server-only';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  listReviewDecisionsQuerySchemaV1,
  listReviewQueueQuerySchemaV1,
  reviewSubmissionEntryRawTransportSchemaV3,
  reviewSubmissionSectionTransportSchemaV3,
  WorkshopReviewError,
  type ListReviewDecisionsQueryV1,
  type ListReviewQueueQueryV1,
  type ReviewDecisionsTransportV1,
  type ReviewQueueTransportV1,
  type ReviewSubmissionDetailTransport,
  type ReviewSubmissionEntryRawTransport,
  type ReviewSubmissionSectionQueryV2,
  type ReviewSubmissionSectionTransport,
  type SubmissionRejectionReadModelV1,
} from '@daoyuan/review/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import { trustedCatalogSnapshotCodec } from '@daoyuan/domain/resolution/contracts';
import {
  ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
} from '@daoyuan/rules/submission/ruleset-version';
import type {
  WorkshopValidationCatalogPort,
} from '@daoyuan/validation/server/catalog';

import { createReviewDiff, createReviewDiffMetadata } from '@daoyuan/domain/content-diff/computation';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { readReleaseDiffBaseline } from '@daoyuan/validation/server/release-baseline';

import {
  resolveSubmissionPublicationCandidate,
} from './current-publication-policy';
import { createDrizzleWorkshopReviewReadPersistence } from './drizzle-read-persistence';
import {
  readNativeSubmissionEntries,
  type ReviewEntryContentResolverFactory,
} from './submission-entry-source';
import {
  readReviewReplacementEffect,
  type ReviewReplacementOriginalReader,
} from './replacement-originals';
import type {
  ReviewBaselinePort,
  ReviewSubmissionAccessRead,
  ReviewSubmissionContentRead,
  ReviewSubmissionRead,
  WorkshopReviewReadPersistence,
} from './persistence';
import {
  allowedReviewPackageTypes,
  canReadSubmissionDiff,
  readReviewSubmission,
  readReviewSubmissionAccess,
  readReviewSubmissionRejection,
  requireVisibleReviewAccess,
  reviewFailure,
  unwrapReviewPersistence,
} from './review-access';
import {
  isReviewContentSectionQuery,
  projectReviewContentSectionTransport,
  projectReviewDecisionsTransport,
  projectReviewDiffTransport,
  projectReviewFeedbackSectionTransport,
  projectReviewQueueTransport,
  projectReviewSubmissionDetailTransport,
  projectReviewSubmissionSectionTransport,
  projectReviewValidationSectionTransport,
} from './transport';

type WorkshopReviewReadOperations<Transaction> = Readonly<{
  listQueue: (
    actor: WorkshopActor,
    transaction: Transaction,
    query: ListReviewQueueQueryV1,
  ) => Promise<ReviewQueueTransportV1>;
  /** The Decided tab: recent decisions of the package types the actor reviews. */
  listDecisions: (
    actor: WorkshopActor,
    transaction: Transaction,
    query: ListReviewDecisionsQueryV1,
  ) => Promise<ReviewDecisionsTransportV1>;
  getSubmission: (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
    queryOptions?: Readonly<{ includeInitialSections: boolean }>,
  ) => Promise<ReviewSubmissionDetailTransport>;
  getSubmissionSection: (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
    query: ReviewSubmissionSectionQueryV2,
  ) => Promise<ReviewSubmissionSectionTransport>;
  getSubmissionReadme: (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
  ) => Promise<string | null>;
  /**
   * Authorizes the raw read; the returned read runs after the transaction,
   * since it may fetch resources or, for an in-place replacement, its target's
   * original.
   */
  openSubmissionEntry: (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
    entryId: string,
  ) => Promise<() => Promise<ReviewSubmissionEntryRawTransport>>;
  getSubmissionStyle: (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
    path: string,
  ) => Promise<string>;
  getDiff: (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
  ) => Promise<ReturnType<typeof projectReviewDiffTransport>>;
  getRejection: (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
  ) => Promise<SubmissionRejectionReadModelV1>;
  /**
   * Admits exactly the actors `getSubmission` shows the submission to, without
   * reading its content, so sibling capabilities can gate their own reads.
   */
  authorizeSubmissionAccess: (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
  ) => Promise<Readonly<{ submissionId: string; snapshotHash: string }>>;
}>;

type CreateWorkshopReviewReadOperationsOptions<Transaction> = Readonly<{
  persistence: WorkshopReviewReadPersistence<Transaction>;
  baseline: ReviewBaselinePort<Transaction>;
  catalog: WorkshopValidationCatalogPort<Transaction>;
  currentRulesetVersion: string;
  entryContent: ReviewEntryContentResolverFactory;
  /** Reads the originals in-place replacements patch; without it every original reads as unavailable. */
  replacementOriginals?: ReviewReplacementOriginalReader;
}>;

const readDiffContent = Effect.fn('review.read-diff-content')(function* <Transaction>(
  transaction: Transaction,
  submission: Pick<ReviewSubmissionContentRead, 'queueItem' | 'baseReleaseId' | 'content'>,
  baseline: ReviewBaselinePort<Transaction>,
) {
  let baselineContent = null;
  if (submission.baseReleaseId !== null) {
    const persisted = yield* awaitPort(baseline.readBaseline(transaction, {
      packageRecordId: submission.queueItem.packageRecordId,
      baseReleaseId: submission.baseReleaseId,
    }));
    if (persisted === null) {
      throw reviewFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    baselineContent = persisted;
  }
  return { baseline: baselineContent, current: submission.content };
});

function initialSectionQueries(submission: ReviewSubmissionRead): ReviewSubmissionSectionQueryV2[] {
  const content = submission.content;
  return [
    { kind: 'entries', offset: 0 },
    ...(Object.keys(content.assets).length > 0 ? [{ kind: 'assets' as const, offset: 0 }] : []),
    ...(content.readme !== null ? [{ kind: 'readme' as const }] : []),
    ...(content.ordering.styleOrder.length > 0 ? [{ kind: 'styles' as const, offset: 0 }] : []),
    ...(content.ordering.openingPresetOrder.length > 0 ? [{ kind: 'opening-presets' as const, offset: 0 }] : []),
    ...(submission.validationReportEnvelope.data.findings.length > 0 ? [{ kind: 'validation' as const, offset: 0 }] : []),
    ...(submission.decision?.outcome === 'rejected' ? [{ kind: 'feedback' as const, offset: 0 }] : []),
  ];
}

export function createWorkshopReviewReadOperations<Transaction>(
  options: CreateWorkshopReviewReadOperationsOptions<Transaction>,
): WorkshopReviewReadOperations<Transaction> {
  const readVisibleSubmission = Effect.fn('review.read-visible-submission')(function* (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
  ): Effect.fn.Return<ReviewSubmissionRead, unknown> {
    const submission = yield* readReviewSubmission(
      options.persistence,
      transaction,
      submissionId,
    );
    requireVisibleReviewAccess(actor, submission);
    return submission;
  });

  /** Admits the actor to a live submission before any of its sources is read. */
  const readVisibleSubmissionAccess = Effect.fn('review.read-visible-submission-access')(function* (
    actor: WorkshopActor,
    transaction: Transaction,
    rawSubmissionId: unknown,
  ): Effect.fn.Return<ReviewSubmissionAccessRead, unknown> {
    const access = yield* awaitPort(readReviewSubmissionAccess(
      options.persistence,
      transaction,
      rawSubmissionId,
    ));
    requireVisibleReviewAccess(actor, access);
    return access;
  });

  const readVisibleContent = Effect.fn('review.read-visible-content')(function* (
    actor: WorkshopActor,
    transaction: Transaction,
    rawSubmissionId: unknown,
  ): Effect.fn.Return<ReviewSubmissionContentRead, unknown> {
    return unwrapReviewPersistence((yield* awaitPort(options.persistence.readSubmissionContent(
      transaction,
      (yield* readVisibleSubmissionAccess(actor, transaction, rawSubmissionId)),
    ))));
  });

  return Object.freeze({
    listQueue(actor, transaction, rawQuery) {
      return runPromise(Effect.gen(function* () {
        const query = listReviewQueueQuerySchemaV1.parse(rawQuery);
        const allowedPackageTypes = allowedReviewPackageTypes(actor);
        if (allowedPackageTypes.length === 0) {
          throw reviewFailure('REVIEW_FORBIDDEN');
        }
        // Rows whose checks ran under another rule set or catalog are flagged, as the detail does.
        const currentCatalog = yield* awaitPort(options.catalog.readCurrent(transaction));
        const queue = unwrapReviewPersistence((yield* awaitPort(options.persistence.listQueue(
          transaction,
          {
            ...query.data,
            allowedPackageTypes,
            currentRulesetVersion: options.currentRulesetVersion,
            currentCatalogHash: currentCatalog.catalogHash,
          },
        ))));
        return projectReviewQueueTransport(queue, actor);
      }));
    },

    listDecisions(actor, transaction, rawQuery) {
      return runPromise(Effect.gen(function* () {
        const query = listReviewDecisionsQuerySchemaV1.parse(rawQuery);
        const allowedPackageTypes = allowedReviewPackageTypes(actor);
        if (allowedPackageTypes.length === 0) {
          throw reviewFailure('REVIEW_FORBIDDEN');
        }
        const decisions = unwrapReviewPersistence((yield* awaitPort(options.persistence.listDecisions(
          transaction,
          { ...query.data, allowedPackageTypes },
        ))));
        return projectReviewDecisionsTransport(decisions, allowedPackageTypes);
      }));
    },

    getSubmission(actor, transaction, submissionId, queryOptions) {
      return runPromise(Effect.gen(function* () {
        const submission = yield* readVisibleSubmission(actor, transaction, submissionId);
        const currentCatalog = yield* awaitPort(options.catalog.readCurrent(transaction));
        let resolutionEvidence;
        try {
          resolutionEvidence = resolveSubmissionPublicationCandidate(
            submission.content,
            submission.validationSnapshot.trustedCatalog.schemaVersion === 2
              ? submission.validationSnapshot.trustedCatalog.data
              : trustedCatalogSnapshotCodec.decode(submission.validationSnapshot.trustedCatalog).data,
          );
        } catch (cause) {
          throw reviewFailure('REVIEW_DATA_INTEGRITY_FAILED', undefined, { cause });
        }
        const report = submission.validationReportEnvelope.data;
        const staleReasons: Array<'ruleset_changed' | 'catalog_changed'> = [];
        if (report.rulesetVersion !== options.currentRulesetVersion) {
          staleReasons.push('ruleset_changed');
        }
        if (report.catalogHash !== currentCatalog.catalogHash) {
          staleReasons.push('catalog_changed');
        }
        return projectReviewSubmissionDetailTransport({
          submission: submission.queueItem,
          publisher: submission.owner,
          content: submission.contentEnvelope,
          validationReport: submission.validationReportEnvelope,
          decision: submission.decision,
          diff: createReviewDiffMetadata((yield* readDiffContent(
            transaction, submission, options.baseline,
          ))),
          resolutionEvidence,
          ...(queryOptions?.includeInitialSections ? {
            initialSections: initialSectionQueries(submission).map((query) => (
              projectReviewSubmissionSectionTransport({
                content: submission.contentEnvelope,
                validationReport: submission.validationReportEnvelope,
                decision: submission.decision,
              }, query)
            )),
          } : {}),
          validationEvidence: {
            isStale: staleReasons.length > 0,
            staleReasons,
          },
        });
      }));
    },

    // A section reads and verifies only the source it serves.
    getSubmissionSection(actor, transaction, submissionId, query) {
      return runPromise(Effect.gen(function* () {
        if (isReviewContentSectionQuery(query)) {
          return projectReviewContentSectionTransport(
            (yield* readVisibleContent(actor, transaction, submissionId)).contentEnvelope,
            query,
          );
        }
        const access = yield* readVisibleSubmissionAccess(actor, transaction, submissionId);
        return query.kind === 'validation'
          ? projectReviewValidationSectionTransport(
            unwrapReviewPersistence((yield* awaitPort(options.persistence.readSubmissionValidationReport(
              transaction,
              access,
            )))),
            query.offset,
          )
          : projectReviewFeedbackSectionTransport(
            unwrapReviewPersistence((yield* awaitPort(options.persistence.readSubmissionDecision(
              transaction,
              access,
            )))),
            query.offset,
          );
      }).pipe(Effect.map(section => reviewSubmissionSectionTransportSchemaV3.parse(section))));
    },

    getSubmissionReadme(actor, transaction, submissionId) {
      return runPromise(Effect.gen(function* () {
        return (yield* readVisibleContent(actor, transaction, submissionId)).content.readme;
      }));
    },

    openSubmissionEntry(actor, transaction, submissionId, entryId) {
      return runPromise(Effect.gen(function* () {
        const submission = yield* readVisibleContent(actor, transaction, submissionId);
        const { content } = submission;
        const entry = Object.hasOwn(content.entries, entryId) ? content.entries[entryId] : undefined;
        if (!entry) {
          throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Review entry not found');
        }
        // A replacement shows what its patch makes of its target's original.
        if (isWorkshopReplacementEntry(entry)) {
          return () => runPromise(Effect.gen(function* () {
            return {
              contentVersion: content.contentVersion,
              entryId,
              type: entry.type,
              operation: 'replace',
              target: entry.target,
              patch: entry.patch,
              effect: yield* readReviewReplacementEffect({
                submissionId: submission.queueItem.submissionId,
                entry,
              }, options.replacementOriginals),
            } as const;
          }));
        }
        // The explicit raw read returns the native body; summaries and section
        // previews stay reference-only and never read resources.
        return () => runPromise(Effect.gen(function* () {
          const native = (yield* readNativeSubmissionEntries(submission, [entryId], options.entryContent))[entryId]!;
          return reviewSubmissionEntryRawTransportSchemaV3.parse({
            contentVersion: content.contentVersion,
            entryId,
            ...native,
            operation: 'add',
          });
        }));
      }));
    },

    getSubmissionStyle(actor, transaction, submissionId, path) {
      return runPromise(Effect.gen(function* () {
        const source = (yield* readVisibleContent(
          actor,
          transaction,
          submissionId,
        )).content.styles[path];
        if (source === undefined) {
          throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Review style not found');
        }
        return source;
      }));
    },

    // A diff compares the verified frozen content with its baseline release, so the report,
    // snapshot and decision it does not show neither load nor block it.
    getDiff(actor, transaction, submissionId) {
      return runPromise(Effect.gen(function* () {
        const access = yield* awaitPort(readReviewSubmissionAccess(
          options.persistence,
          transaction,
          submissionId,
        ));
        if (!canReadSubmissionDiff(actor, access)) {
          throw reviewFailure('SUBMISSION_NOT_FOUND');
        }
        const submission = unwrapReviewPersistence((yield* awaitPort(
          options.persistence.readSubmissionContent(transaction, access),
        )));
        const sides = yield* readDiffContent(transaction, submission, options.baseline);
        return projectReviewDiffTransport(createReviewDiff(sides), sides);
      }));
    },

    getRejection(actor, transaction, submissionId) {
      return runPromise(readReviewSubmissionRejection(
        options.persistence,
        actor,
        transaction,
        submissionId,
      ));
    },

    authorizeSubmissionAccess(actor, transaction, rawSubmissionId) {
      return runPromise(Effect.gen(function* () {
        const access = yield* readVisibleSubmissionAccess(actor, transaction, rawSubmissionId);
        return Object.freeze({
          submissionId: access.queueItem.submissionId,
          snapshotHash: access.queueItem.snapshotHash,
        });
      }));
    },
  });
}

/**
 * The Drizzle-backed read operations over the platform's validation catalog
 * and private entry-content resources.
 */
export function createDrizzleWorkshopReviewReadOperations(
  options: Readonly<{
    catalog: WorkshopValidationCatalogPort<WorkshopDatabaseTransaction>;
    entryContent: ReviewEntryContentResolverFactory;
    /** The app's reader of replacement originals; see `ReviewReplacementOriginalReader`. */
    replacementOriginals?: ReviewReplacementOriginalReader;
  }>,
): WorkshopReviewReadOperations<WorkshopDatabaseTransaction> {
  return createWorkshopReviewReadOperations<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopReviewReadPersistence(),
    baseline: { readBaseline: (transaction, address) => runPromise(readReleaseDiffBaseline(transaction, address)) },
    catalog: options.catalog,
    currentRulesetVersion: ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
    entryContent: options.entryContent,
    ...(options.replacementOriginals === undefined ? {} : { replacementOriginals: options.replacementOriginals }),
  });
}

export type {
  ReviewReplacementOriginal,
  ReviewReplacementOriginalReader,
  ReviewReplacementOriginalRequest,
} from './replacement-originals';
