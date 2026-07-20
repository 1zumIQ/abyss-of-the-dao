import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  and,
  eq,
  isNull,
  sql,
} from 'drizzle-orm';
import { v7 as uuidV7 } from 'uuid';

import {
  hasWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  publicationAttemptIdSchema,
} from '@/modules/publication/domain';
import { decodePersistedPublicationBuildPlan } from '@/modules/publication/server';
import { releasePublicationIdSchema } from '@/modules/review/domain';
import { submissionContentCodec } from '@/modules/validation/domain';
import type {
  WorkshopValidationCatalogPort,
} from '@/modules/validation/server';
import {
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopPublicationAttempts,
  workshopPublicationBuilds,
  workshopReleasePublicationObjects,
  workshopReleasePublications,
  workshopSubmissions,
} from '@/platform/database/schema';

import type { WorkshopApprovalPublicationPlanFactory } from './approval-publication';
import {
  encodePublicationBuildPlan,
  hashPersistedReviewEnvelope,
} from './canonical';
import { isSubmissionCurrentlyPublishable } from './current-publication-policy';

export type WorkshopLegacyPublicationRetryConfigurationResult =
  | Readonly<{ status: 'not_legacy' }>
  | Readonly<{
      status: 'handled';
      changed: boolean;
      preparation: Readonly<{ status: 'ready' | 'terminal' }>;
    }>;

export type WorkshopLegacyPublicationRetryConfigurationPort<Transaction> = Readonly<{
  configureForRetry: (record: Readonly<{
    actor: WorkshopActor;
    transaction: Transaction;
    releasePublicationId: string;
    clientRequestId: string;
  }>) => Promise<WorkshopLegacyPublicationRetryConfigurationResult>;
}>;

export type CreateWorkshopLegacyPublicationRetryConfigurationOptions = Readonly<{
  catalog: WorkshopValidationCatalogPort<WorkshopDatabaseTransaction>;
  approvalPublicationPlan: WorkshopApprovalPublicationPlanFactory;
  generatePlannedReleaseId?: () => string;
  now?: () => string;
}>;

type LegacyPublicationConfigurationErrorCode =
  | 'PUBLICATION_NOT_FOUND'
  | 'PUBLICATION_STATE_CONFLICT';

export class WorkshopLegacyPublicationConfigurationError extends Error {
  constructor(readonly code: LegacyPublicationConfigurationErrorCode) {
    super(code === 'PUBLICATION_NOT_FOUND'
      ? 'The Workshop publication does not exist'
      : 'The legacy Workshop publication cannot be configured safely');
    this.name = 'WorkshopLegacyPublicationConfigurationError';
  }
}

function conflict(): never {
  throw new WorkshopLegacyPublicationConfigurationError(
    'PUBLICATION_STATE_CONFLICT',
  );
}

function canonicalEqual(left: unknown, right: unknown): boolean {
  try {
    return requireCanonicalJson(left) === requireCanonicalJson(right);
  } catch {
    return false;
  }
}

function preparationForAttempt(attempt: Readonly<{
  status: string;
  workflowRunId: string | null;
}>): Readonly<{ status: 'ready' | 'terminal' }> {
  return Object.freeze({
    status: attempt.status === 'pending' && attempt.workflowRunId === null
      ? 'ready'
      : 'terminal',
  });
}

/**
 * Upgrades the M10 lineage-only publication exactly once inside the existing
 * reviewer retry transaction. SQL migrations cannot choose deployment-local
 * signing, Store, origin, or catalog facts, so those values are frozen here
 * before the already-committed approval is dispatched for the first time.
 */
export function createWorkshopLegacyPublicationRetryConfiguration(
  options: CreateWorkshopLegacyPublicationRetryConfigurationOptions,
): WorkshopLegacyPublicationRetryConfigurationPort<WorkshopDatabaseTransaction> {
  const {
    catalog,
    approvalPublicationPlan,
    generatePlannedReleaseId = uuidV7,
    now = () => new Date().toISOString(),
  } = options;

  return Object.freeze({
    async configureForRetry(rawRecord) {
      const releasePublicationId = releasePublicationIdSchema.parse(
        rawRecord.releasePublicationId,
      );
      const attemptId = publicationAttemptIdSchema.parse(
        rawRecord.clientRequestId,
      );

      // Preserve the global package -> publication -> attempt lock order used
      // by hard delete, finalization, and ordinary retry registration.
      const [identity] = await rawRecord.transaction.select({
        packageRecordId: workshopReleasePublications.packageRecordId,
        packageId: workshopReleasePublications.packageId,
      }).from(workshopReleasePublications).where(eq(
        workshopReleasePublications.releasePublicationId,
        releasePublicationId,
      ));
      if (!identity) {
        throw new WorkshopLegacyPublicationConfigurationError(
          'PUBLICATION_NOT_FOUND',
        );
      }

      const capability = identity.packageId.startsWith('dlc:')
        ? 'manage_dlc'
        : 'review_mod';
      if (!hasWorkshopCapability(rawRecord.actor, capability)) {
        throw new WorkshopLegacyPublicationConfigurationError(
          'PUBLICATION_NOT_FOUND',
        );
      }

      const [packageRow] = await rawRecord.transaction.select({
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        deletedAt: workshopPackages.deletedAt,
      }).from(workshopPackages).where(eq(
        workshopPackages.packageRecordId,
        identity.packageRecordId,
      )).for('update');
      if (
        !packageRow
        || packageRow.packageId !== identity.packageId
        || packageRow.deletedAt !== null
      ) conflict();

      const [publication] = await rawRecord.transaction.select().from(
        workshopReleasePublications,
      ).where(eq(
        workshopReleasePublications.releasePublicationId,
        releasePublicationId,
      )).for('update');
      if (
        !publication
        || publication.packageRecordId !== packageRow.packageRecordId
        || publication.packageId !== packageRow.packageId
        || publication.inputHash
          !== hashPersistedReviewEnvelope(publication.inputEnvelope)
      ) conflict();

      let plan;
      try {
        plan = decodePersistedPublicationBuildPlan(
          publication.inputEnvelope,
          publication.inputHash,
        ).data;
      } catch {
        conflict();
      }

      if (plan.configuration === 'configured') {
        if (
          publication.executionSchemaVersion !== 2
          || publication.plannedReleaseId !== plan.plannedReleaseId
        ) conflict();
        const [attempt] = await rawRecord.transaction.select({
          releasePublicationId: workshopPublicationAttempts.releasePublicationId,
          reason: workshopPublicationAttempts.reason,
          initiatedByProfileId: workshopPublicationAttempts.initiatedByProfileId,
          status: workshopPublicationAttempts.status,
          workflowRunId: workshopPublicationAttempts.workflowRunId,
        }).from(workshopPublicationAttempts).where(eq(
          workshopPublicationAttempts.attemptId,
          attemptId,
        )).for('update');
        if (
          attempt?.releasePublicationId === releasePublicationId
          && attempt.reason === 'initial'
          && attempt.initiatedByProfileId === rawRecord.actor.profileId
        ) {
          return Object.freeze({
            status: 'handled',
            changed: false,
            preparation: preparationForAttempt(attempt),
          });
        }
        return Object.freeze({ status: 'not_legacy' });
      }

      if (
        publication.status !== 'pending'
        || publication.executionSchemaVersion !== null
        || publication.plannedReleaseId !== null
        || publication.leaseGeneration !== 0
        || publication.activeAttemptId !== null
        || publication.activeWorkflowRunId !== null
        || publication.leaseAcquiredAt !== null
        || publication.leaseRenewedAt !== null
        || publication.leaseExpiresAt !== null
        || publication.objectPlanCount !== null
        || publication.objectPlanHash !== null
        || publication.objectPlanSealedAt !== null
      ) conflict();

      const [globallyExistingAttempt] = await rawRecord.transaction.select({
        attemptId: workshopPublicationAttempts.attemptId,
      }).from(workshopPublicationAttempts).where(eq(
        workshopPublicationAttempts.attemptId,
        attemptId,
      )).for('update');
      if (globallyExistingAttempt) conflict();

      const [workflow, submission, [sideEffects]] = await Promise.all([
        rawRecord.transaction.select({
          packageRecordId: workshopPackageVersionWorkflows.packageRecordId,
          status: workshopPackageVersionWorkflows.status,
          baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
        }).from(workshopPackageVersionWorkflows).where(eq(
          workshopPackageVersionWorkflows.workItemId,
          publication.workItemId,
        )).for('update').then((rows) => rows[0]),
        rawRecord.transaction.select({
          submissionId: workshopSubmissions.submissionId,
          packageRecordId: workshopSubmissions.packageRecordId,
          workItemId: workshopSubmissions.workItemId,
          snapshotId: workshopSubmissions.snapshotId,
          snapshotHash: workshopSubmissions.snapshotHash,
          validationRunId: workshopSubmissions.validationRunId,
          rulesetVersion: workshopSubmissions.rulesetVersion,
          rulesetManifestHash: workshopSubmissions.rulesetManifestHash,
          reportHash: workshopSubmissions.reportHash,
          contentEnvelope: workshopSubmissions.contentEnvelope,
          contentHash: workshopSubmissions.contentHash,
          packageId: workshopSubmissions.packageId,
          version: workshopSubmissions.version,
        }).from(workshopSubmissions).where(eq(
          workshopSubmissions.submissionId,
          publication.submissionId,
        )).for('update').then((rows) => rows[0]),
        rawRecord.transaction.select({
          attemptCount: sql<number>`(
            select count(*)::integer from ${workshopPublicationAttempts}
            where ${workshopPublicationAttempts.releasePublicationId}
              = ${releasePublicationId}
          )`,
          objectCount: sql<number>`(
            select count(*)::integer from ${workshopReleasePublicationObjects}
            where ${workshopReleasePublicationObjects.releasePublicationId}
              = ${releasePublicationId}
          )`,
          buildCount: sql<number>`(
            select count(*)::integer from ${workshopPublicationBuilds}
            where ${workshopPublicationBuilds.releasePublicationId}
              = ${releasePublicationId}
          )`,
        }).from(sql`(select 1) as workshop_legacy_publication_side_effects`),
      ]);

      if (
        !workflow
        || workflow.packageRecordId !== publication.packageRecordId
        || workflow.status !== 'approved'
        || !submission
        || submission.packageRecordId !== publication.packageRecordId
        || submission.workItemId !== publication.workItemId
        || !sideEffects
        || sideEffects.attemptCount !== 0
        || sideEffects.objectCount !== 0
        || sideEffects.buildCount !== 0
      ) conflict();

      const expectedLineage = {
        releasePublicationId: publication.releasePublicationId,
        approvalDecisionId: publication.approvalDecisionId,
        submissionId: publication.submissionId,
        packageRecordId: publication.packageRecordId,
        workItemId: publication.workItemId,
        snapshotId: publication.snapshotId,
        snapshotHash: publication.snapshotHash,
        validationRunId: publication.validationRunId,
        rulesetVersion: publication.rulesetVersion,
        rulesetManifestHash: publication.rulesetManifestHash,
        reportHash: publication.reportHash,
        contentHash: publication.contentHash,
        packageId: publication.packageId,
        version: publication.version,
      };
      if (
        !canonicalEqual(plan.sourceLineage, expectedLineage)
        || !canonicalEqual({
          submissionId: submission.submissionId,
          packageRecordId: submission.packageRecordId,
          workItemId: submission.workItemId,
          snapshotId: submission.snapshotId,
          snapshotHash: submission.snapshotHash,
          validationRunId: submission.validationRunId,
          rulesetVersion: submission.rulesetVersion,
          rulesetManifestHash: submission.rulesetManifestHash,
          reportHash: submission.reportHash,
          contentHash: submission.contentHash,
          packageId: submission.packageId,
          version: submission.version,
        }, {
          submissionId: expectedLineage.submissionId,
          packageRecordId: expectedLineage.packageRecordId,
          workItemId: expectedLineage.workItemId,
          snapshotId: expectedLineage.snapshotId,
          snapshotHash: expectedLineage.snapshotHash,
          validationRunId: expectedLineage.validationRunId,
          rulesetVersion: expectedLineage.rulesetVersion,
          rulesetManifestHash: expectedLineage.rulesetManifestHash,
          reportHash: expectedLineage.reportHash,
          contentHash: expectedLineage.contentHash,
          packageId: expectedLineage.packageId,
          version: expectedLineage.version,
        })
        || submission.contentHash
          !== hashPersistedReviewEnvelope(submission.contentEnvelope)
      ) conflict();

      let content;
      try {
        content = submissionContentCodec.decode(submission.contentEnvelope).data;
      } catch {
        conflict();
      }
      const frozenCatalog = await catalog.readCurrent(rawRecord.transaction);
      if (
        frozenCatalog.catalogHash
          !== hashPersistedReviewEnvelope(frozenCatalog.envelope)
        || !isSubmissionCurrentlyPublishable(content, frozenCatalog)
      ) conflict();

      const buildPlan = approvalPublicationPlan.createPlan({
        plannedReleaseId: generatePlannedReleaseId(),
        sourceLineage: {
          ...expectedLineage,
          baseReleaseId: workflow.baseReleaseId,
        },
        approvalCatalog: frozenCatalog.envelope,
        approvalCatalogHash: frozenCatalog.catalogHash,
        frozenAt: now(),
      });
      const encodedBuildPlan = encodePublicationBuildPlan(buildPlan);

      const [updated] = await rawRecord.transaction.update(
        workshopReleasePublications,
      ).set({
        plannedReleaseId: buildPlan.plannedReleaseId,
        executionSchemaVersion: 2,
        inputEnvelope: encodedBuildPlan.envelope,
        inputHash: encodedBuildPlan.sha256,
        updatedAt: sql`statement_timestamp()`,
      }).where(and(
        eq(
          workshopReleasePublications.releasePublicationId,
          releasePublicationId,
        ),
        eq(workshopReleasePublications.status, 'pending'),
        isNull(workshopReleasePublications.executionSchemaVersion),
        isNull(workshopReleasePublications.plannedReleaseId),
      )).returning({
        releasePublicationId: workshopReleasePublications.releasePublicationId,
      });
      if (!updated) conflict();

      await rawRecord.transaction.insert(workshopPublicationAttempts).values({
        attemptId,
        releasePublicationId,
        reason: 'initial',
        initiatedByProfileId: rawRecord.actor.profileId,
        status: 'pending',
        createdAt: sql`statement_timestamp()`,
        updatedAt: sql`statement_timestamp()`,
      });

      return Object.freeze({
        status: 'handled',
        changed: true,
        preparation: Object.freeze({ status: 'ready' }),
      });
    },
  });
}
