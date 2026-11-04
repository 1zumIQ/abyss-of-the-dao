import 'server-only';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  listReviewQueueQuerySchemaV1,
  reviewSubmissionEntryRawTransportSchemaV2,
  reviewSubmissionIdSchema,
  WorkshopReviewError,
  type ListReviewQueueQueryV1,
  type ReviewQueueTransportV1,
  type ReviewSubmissionDetailTransport,
  type ReviewSubmissionEntryRawTransport,
  type ReviewSubmissionSectionQueryV2,
  type ReviewSubmissionSectionTransport,
  type SubmissionRejectionReadModelV1,
} from '@daoyuan/review/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { trustedCatalogSnapshotCodec } from '@daoyuan/domain/resolution/contracts';
import {
  isWorkshopEntryResourceReference,
  materializeWorkshopEntries,
  type EntryContentResolver,
} from '@daoyuan/domain/entry-content/resource';
import { verifyLegacyEntryContentRecord } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import {
  ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
} from '@daoyuan/rules/submission/ruleset-version';
import type {
  WorkshopValidationCatalogPort,
} from '@daoyuan/validation/server/catalog';

import {
  createDrizzleWorkshopContentDiffBaselinePort,
  createReviewDiff,
  createReviewDiffMetadata,
} from '@daoyuan/review/content-diff';

import {
  resolveSubmissionPublicationCandidate,
} from './current-publication-policy';
import { createDrizzleWorkshopReviewReadPersistence } from './drizzle-read-persistence';
import type {
  ReviewBaselinePort,
  ReviewSubmissionRead,
  WorkshopReviewReadPersistence,
} from './persistence';
import {
  allowedReviewPackageTypes,
  canReadSubmissionDiff,
  readReviewSubmission,
  readReviewSubmissionRejection,
  requireVisibleReviewAccess,
  reviewFailure,
  unwrapReviewPersistence,
} from './review-access';
import {
  projectReviewDiffTransport,
  projectReviewQueueTransport,
  projectReviewSubmissionDetailTransport,
  projectReviewSubmissionSectionTransport,
} from './transport';

type WorkshopReviewReadOperations<Transaction> = Readonly<{
  listQueue: (
    actor: WorkshopActor,
    transaction: Transaction,
    query: ListReviewQueueQueryV1,
  ) => Promise<ReviewQueueTransportV1>;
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
  getSubmissionEntry: (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
    entryId: string,
  ) => Promise<ReviewSubmissionEntryRawTransport>;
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

/** Reads a package's verified entry-content resources for one operation. */
export type ReviewEntryContentResolverFactory = (packageRecordId: string) => EntryContentResolver;

type CreateWorkshopReviewReadOperationsOptions<Transaction> = Readonly<{
  persistence: WorkshopReviewReadPersistence<Transaction>;
  baseline: ReviewBaselinePort<Transaction>;
  catalog: WorkshopValidationCatalogPort<Transaction>;
  currentRulesetVersion: string;
  entryContent: ReviewEntryContentResolverFactory;
}>;

async function readDiffContent<Transaction>(
  transaction: Transaction,
  submission: ReviewSubmissionRead,
  baseline: ReviewBaselinePort<Transaction>,
) {
  let baselineContent = null;
  if (submission.baseReleaseId !== null) {
    const persisted = await baseline.readBaseline(transaction, {
      packageRecordId: submission.queueItem.packageRecordId,
      baseReleaseId: submission.baseReleaseId,
    });
    if (persisted === null) {
      throw reviewFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    baselineContent = persisted;
  }
  return { baseline: baselineContent, current: submission.content };
}

type SubmittedEntry = ReviewSubmissionRead['content']['entries'][string];

/**
 * The native body of one submitted entry. An inline entry is returned as
 * stored. A Regex/script entry is a resource reference: its resource is read
 * from the submission's own package and verified, and a frozen record whose
 * bodies moved to resources is first checked against its recorded identity.
 * Any failure is a data integrity failure, never a partial body.
 */
async function readNativeSubmissionEntry(
  submission: ReviewSubmissionRead,
  entryId: string,
  entry: SubmittedEntry,
  entryContent: ReviewEntryContentResolverFactory,
): Promise<Readonly<{ type: SubmittedEntry['type']; content: unknown }>> {
  if (!isWorkshopEntryResourceReference(entry)) return entry as Readonly<{ type: SubmittedEntry['type']; content: unknown }>;
  try {
    const resolver = entryContent(submission.queueItem.packageRecordId);
    const { storedContent } = submission;
    if (!await verifyLegacyEntryContentRecord(storedContent.envelope, storedContent, resolver, canonicalJsonIdentity)) {
      throw new Error('Frozen submission content does not match its recorded identity');
    }
    const materialized = await materializeWorkshopEntries(
      { [entryId]: entry },
      submission.content.contentVersion,
      resolver,
    );
    return materialized[entryId]!;
  } catch (cause) {
    throw reviewFailure('REVIEW_DATA_INTEGRITY_FAILED', undefined, { cause });
  }
}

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
  async function readVisibleSubmission(
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
  ): Promise<ReviewSubmissionRead> {
    const submission = await readReviewSubmission(
      options.persistence,
      transaction,
      submissionId,
    );
    requireVisibleReviewAccess(actor, submission);
    return submission;
  }

  return Object.freeze({
    async listQueue(actor, transaction, rawQuery) {
      const query = listReviewQueueQuerySchemaV1.parse(rawQuery);
      const allowedPackageTypes = allowedReviewPackageTypes(actor);
      if (allowedPackageTypes.length === 0) {
        throw reviewFailure('REVIEW_FORBIDDEN');
      }
      const queue = unwrapReviewPersistence(await options.persistence.listQueue(
        transaction,
        { ...query.data, allowedPackageTypes },
      ));
      return projectReviewQueueTransport(queue, actor);
    },

    async getSubmission(actor, transaction, submissionId, queryOptions) {
      const submission = await readVisibleSubmission(actor, transaction, submissionId);
      const currentCatalog = await options.catalog.readCurrent(transaction);
      let resolutionEvidence;
      try {
        resolutionEvidence = resolveSubmissionPublicationCandidate(
          submission.content,
          trustedCatalogSnapshotCodec.decode(submission.validationSnapshot.trustedCatalog).data,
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
        content: submission.contentEnvelope,
        validationReport: submission.validationReportEnvelope,
        decision: submission.decision,
        diff: createReviewDiffMetadata(await readDiffContent(
          transaction, submission, options.baseline,
        )),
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
    },

    async getSubmissionSection(actor, transaction, submissionId, query) {
      const submission = await readVisibleSubmission(actor, transaction, submissionId);
      return projectReviewSubmissionSectionTransport({
        content: submission.contentEnvelope,
        validationReport: submission.validationReportEnvelope,
        decision: submission.decision,
      }, query);
    },

    async getSubmissionReadme(actor, transaction, submissionId) {
      return (await readVisibleSubmission(actor, transaction, submissionId)).content.readme;
    },

    async getSubmissionEntry(actor, transaction, submissionId, entryId) {
      const submission = await readVisibleSubmission(actor, transaction, submissionId);
      const { content } = submission;
      const entry = Object.hasOwn(content.entries, entryId) ? content.entries[entryId] : undefined;
      if (!entry) {
        throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Review entry not found');
      }
      // The explicit raw read returns the native body; summaries and section
      // previews stay reference-only and never read resources.
      const native = await readNativeSubmissionEntry(submission, entryId, entry, options.entryContent);
      return reviewSubmissionEntryRawTransportSchemaV2.parse({
        contentVersion: content.contentVersion,
        entryId,
        type: native.type,
        content: native.content,
      });
    },

    async getSubmissionStyle(actor, transaction, submissionId, path) {
      const source = (await readVisibleSubmission(
        actor,
        transaction,
        submissionId,
      )).content.styles[path];
      if (source === undefined) {
        throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Review style not found');
      }
      return source;
    },

    async getDiff(actor, transaction, submissionId) {
      const submission = await readReviewSubmission(
        options.persistence,
        transaction,
        submissionId,
      );
      if (!canReadSubmissionDiff(actor, submission)) {
        throw reviewFailure('SUBMISSION_NOT_FOUND');
      }
      return projectReviewDiffTransport(
        createReviewDiff(await readDiffContent(transaction, submission, options.baseline)),
      );
    },

    getRejection(actor, transaction, submissionId) {
      return readReviewSubmissionRejection(
        options.persistence,
        actor,
        transaction,
        submissionId,
      );
    },

    async authorizeSubmissionAccess(actor, transaction, rawSubmissionId) {
      const access = unwrapReviewPersistence(await options.persistence.readSubmissionAccess(
        transaction,
        reviewSubmissionIdSchema.parse(rawSubmissionId),
      ));
      requireVisibleReviewAccess(actor, access);
      return Object.freeze({
        submissionId: access.queueItem.submissionId,
        snapshotHash: access.queueItem.snapshotHash,
      });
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
  }>,
): WorkshopReviewReadOperations<WorkshopDatabaseTransaction> {
  return createWorkshopReviewReadOperations<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopReviewReadPersistence(),
    baseline: createDrizzleWorkshopContentDiffBaselinePort(),
    catalog: options.catalog,
    currentRulesetVersion: ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
    entryContent: options.entryContent,
  });
}
