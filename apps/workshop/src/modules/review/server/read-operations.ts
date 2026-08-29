import 'server-only';

import type { ReviewDiffDataV1 } from '@/modules/content-diff/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import {
  listReviewQueueQuerySchemaV1,
  reviewSubmissionDetailReadModelSchemaV1,
  reviewSubmissionEntryRawTransportSchemaV1,
  WorkshopReviewError,
  type ListReviewQueueQueryV1,
  type ReviewQueueTransportV1,
  type ReviewSubmissionDetailTransportV1,
  type ReviewSubmissionEntryRawTransportV1,
  type ReviewSubmissionSectionQueryV1,
  type ReviewSubmissionSectionTransportV1,
  type SubmissionRejectionReadModelV1,
} from '@/modules/review/domain';
import { submissionContentDataSchemaV1 } from '@/modules/validation/domain';
import {
  createDrizzleWorkshopTrustedPackageCatalogReadPort,
} from '@/modules/resolution/server/drizzle-trusted-package-catalog';
import {
  createPublishedWorkshopValidationCatalogPort,
} from '@/modules/validation/server/published-catalog';
import {
  ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
} from '@/modules/validation/server/ruleset-version';
import type {
  FrozenWorkshopValidationCatalog,
  WorkshopValidationCatalogPort,
} from '@/modules/validation/server/catalog';

import {
  resolveSubmissionPublicationCandidate,
} from './current-publication-policy';
import { hashPersistedReviewEnvelope } from './canonical';
import { createReviewDiff } from './diff-engine';
import { createDrizzleWorkshopReviewReadPersistence } from './drizzle-read-persistence';
import type {
  ReviewBaselinePort,
  ReviewSubmissionRead,
  WorkshopReviewReadPersistence,
} from './persistence';
import { createDrizzleWorkshopReviewBaselinePort } from './release-baseline';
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

export type WorkshopReviewReadOperations<Transaction> = Readonly<{
  listQueue: (
    actor: WorkshopActor,
    transaction: Transaction,
    query: ListReviewQueueQueryV1,
  ) => Promise<ReviewQueueTransportV1>;
  getSubmission: (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
  ) => Promise<ReviewSubmissionDetailTransportV1>;
  getSubmissionSection: (
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: unknown,
    query: ReviewSubmissionSectionQueryV1,
  ) => Promise<ReviewSubmissionSectionTransportV1>;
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
  ) => Promise<ReviewSubmissionEntryRawTransportV1>;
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
}>;

export type CreateWorkshopReviewReadOperationsOptions<Transaction> = Readonly<{
  persistence: WorkshopReviewReadPersistence<Transaction>;
  baseline: ReviewBaselinePort<Transaction>;
  catalog: WorkshopValidationCatalogPort<Transaction>;
  currentRulesetVersion: string;
}>;

async function readDiff<Transaction>(
  transaction: Transaction,
  submission: ReviewSubmissionRead,
  baseline: ReviewBaselinePort<Transaction>,
): Promise<ReviewDiffDataV1> {
  let baselineContent = null;
  if (submission.baseReleaseId !== null) {
    const persisted = await baseline.readBaseline(transaction, {
      packageRecordId: submission.queueItem.packageRecordId,
      baseReleaseId: submission.baseReleaseId,
    });
    if (persisted === null) {
      throw reviewFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    baselineContent = submissionContentDataSchemaV1.parse(persisted);
  }
  return createReviewDiff({ baseline: baselineContent, current: submission.content });
}

function assertCatalogIntegrity(catalog: FrozenWorkshopValidationCatalog): void {
  if (hashPersistedReviewEnvelope(catalog.envelope) !== catalog.catalogHash) {
    throw reviewFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }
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

    async getSubmission(actor, transaction, submissionId) {
      const submission = await readVisibleSubmission(actor, transaction, submissionId);
      const currentCatalog = await options.catalog.readCurrent(transaction);
      assertCatalogIntegrity(currentCatalog);
      let resolutionEvidence;
      try {
        resolutionEvidence = resolveSubmissionPublicationCandidate(
          submission.content,
          submission.validationSnapshot.trustedCatalog.data,
        );
      } catch {
        throw reviewFailure('REVIEW_DATA_INTEGRITY_FAILED');
      }
      const report = submission.validationReportEnvelope.data;
      const staleReasons: Array<'ruleset_changed' | 'catalog_changed'> = [];
      if (report.rulesetVersion !== options.currentRulesetVersion) {
        staleReasons.push('ruleset_changed');
      }
      if (report.catalogHash !== currentCatalog.catalogHash) {
        staleReasons.push('catalog_changed');
      }
      return projectReviewSubmissionDetailTransport(
        reviewSubmissionDetailReadModelSchemaV1.parse({
          submission: submission.queueItem,
          content: submission.contentEnvelope,
          validationReport: submission.validationReportEnvelope,
          decision: submission.decision,
          diff: await readDiff(transaction, submission, options.baseline),
          resolutionEvidence,
          validationEvidence: {
            isStale: staleReasons.length > 0,
            staleReasons,
          },
        }),
      );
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
      const entry = (await readVisibleSubmission(
        actor,
        transaction,
        submissionId,
      )).content.entries[entryId];
      if (!entry) {
        throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Review entry not found');
      }
      return reviewSubmissionEntryRawTransportSchemaV1.parse({
        entryId,
        type: entry.type,
        content: entry.content,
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
        await readDiff(transaction, submission, options.baseline),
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
  });
}

const trustedPackages = createDrizzleWorkshopTrustedPackageCatalogReadPort();

export const workshopReviewReadOperations = createWorkshopReviewReadOperations({
  persistence: createDrizzleWorkshopReviewReadPersistence(),
  baseline: createDrizzleWorkshopReviewBaselinePort(),
  catalog: createPublishedWorkshopValidationCatalogPort(
    trustedPackages.loadTrustedPackages,
  ),
  currentRulesetVersion: ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
});
