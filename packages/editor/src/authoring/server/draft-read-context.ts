import 'server-only';

import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import {
  readAuthoringDraftProjections,
  type AuthoringDraftReadProjection,
  type AuthoringDraftReadSelection,
} from '@daoyuan/editor/drafts/draft-read-projection';
import { AuthoringDraftSliceIntegrityError } from '@daoyuan/editor/drafts/draft-slice-storage';
import {
  hasWorkshopCapability,
  hasWorkshopPackageMutationCapability,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  workshopAuthoringDrafts,
  workshopPackageVersionWorkflows,
} from '@daoyuan/database/workshop/schema';
import { workshopPackages } from '@daoyuan/database/workshop/schema';
import { workshopPackageReleases } from '@daoyuan/database/workshop/schema';
import { workshopSubmissionLineage } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { WorkshopAuthoringReadModelError } from './read-model';
import {
  authoringPackageAccessCondition,
  authoringWorkItemReleaseSubquery,
  latestAuthoringReleaseSubquery,
} from './read-sql';

export type AuthoringWorkItemStatus = typeof workshopPackageVersionWorkflows.$inferSelect['status'];

export type AuthoringDraftContextRow = NonNullable<Effect.Success<ReturnType<typeof readAuthoringDraftContextRow>>>;

export type LoadedAuthoringDraftContext = Readonly<{
  actor: WorkshopActor;
  row: AuthoringDraftContextRow;
}>;

export function requireAuthoringDraftProjectionValue<Value>(value: Value | undefined): Value {
  if (value === undefined) {
    return authoringReadIntegrityFailure('The requested Workshop Draft projection is missing');
  }
  return value;
}

export const loadAuthoringDraftProjection = Effect.fn('editor.load-authoring-draft-projection')(function* (
  transaction: WorkshopDatabaseTransaction,
  context: LoadedAuthoringDraftContext,
  selection: AuthoringDraftReadSelection,
): Effect.fn.Return<AuthoringDraftReadProjection, unknown> {
  return yield* readAuthoringDraftProjections(transaction, [context.row.draftId], selection).pipe(
    Effect.mapError(asUnreadableDraftContent('The requested Workshop Draft content is not current-readable')),
    Effect.map((projections) => {
      const projection = projections.get(context.row.draftId);
      if (!projection || projection.revision !== context.row.revision) {
        return authoringReadIntegrityFailure('Workshop Draft projection revision does not match');
      }
      return projection;
    }),
    withFailurePhase('draft_projection'),
  );
});

/** Names stored Draft content a projection could not read; any other failure of the read keeps its own name. */
export function asUnreadableDraftContent(message: string) {
  return (error: unknown): unknown => (error instanceof AuthoringDraftSliceIntegrityError
    ? new WorkshopAuthoringReadModelError('AUTHORING_READ_MODEL_INTEGRITY_FAILED', message, { cause: error })
    : error);
}

export function authoringReadIntegrityFailure(
  message: string,
  options?: ConstructorParameters<typeof WorkshopAuthoringReadModelError>[2],
): never {
  throw new WorkshopAuthoringReadModelError(
    'AUTHORING_READ_MODEL_INTEGRITY_FAILED',
    message,
    options,
  );
}

/**
 * Owners read their own MOD Drafts whatever their account status: a ban
 * disables writes, not reading what they authored. DLC and cross-author reads
 * need an active capability.
 */
function canReadPackage(
  actor: WorkshopActor,
  packageType: WorkshopPackageType,
  ownerProfileId: string | null,
): boolean {
  if (packageType === 'dlc') return hasWorkshopCapability(actor, 'manage_dlc');
  return ownerProfileId === actor.profileId
    || hasWorkshopPackageMutationCapability(actor, packageType, ownerProfileId, 'edit_owned_mod');
}

export function assertAuthoringDraftFreezeByWorkflow(
  workflowStatus: AuthoringWorkItemStatus,
  frozenAt: Date | null,
): void {
  if ((workflowStatus === 'draft') !== (frozenAt === null)) {
    return authoringReadIntegrityFailure(
      'Workshop Draft freeze state does not match its workflow',
    );
  }
}

export function authoringReleaseDescriptor(
  releaseId: string | null,
  version: string | null,
  publishedAt: Date | null,
) {
  if (releaseId === null && version === null && publishedAt === null) return null;
  if (!releaseId || !version || !publishedAt) {
    return authoringReadIntegrityFailure('Workshop release descriptor lineage is incomplete');
  }
  return { releaseId, version, publishedAt: publishedAt.toISOString() };
}

const readAuthoringDraftContextRow = Effect.fn('editor.read-authoring-draft-context-row')(function* (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) {
  const activeWorkflow = alias(
    workshopPackageVersionWorkflows,
    'authoring_active_workflow',
  );
  const baseRelease = alias(workshopPackageReleases, 'authoring_base_release');
  const workItemRelease = authoringWorkItemReleaseSubquery(transaction);
  // Rank only the requested Draft's complete package partition, not site-wide history.
  const latestRelease = latestAuthoringReleaseSubquery(transaction, inArray(
    workshopPackageReleases.packageRecordId,
    transaction.select({
      packageRecordId: workshopPackageVersionWorkflows.packageRecordId,
    }).from(workshopAuthoringDrafts).innerJoin(
      workshopPackageVersionWorkflows,
      eq(
        workshopPackageVersionWorkflows.workItemId,
        workshopAuthoringDrafts.workItemId,
      ),
    ).where(eq(workshopAuthoringDrafts.draftId, draftId)),
  ));

  const [row] = yield* awaitPort(transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    authoringMode: workshopPackages.authoringMode,
    slug: workshopPackages.slug,
    ownerProfileId: workshopPackages.ownerProfileId,
    firstPublishedAt: workshopPackages.firstPublishedAt,
    deletedAt: workshopPackages.deletedAt,
    workItemId: workshopPackageVersionWorkflows.workItemId,
    workflowStatus: workshopPackageVersionWorkflows.status,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
    revisedFromSubmissionId: workshopPackageVersionWorkflows.revisedFromSubmissionId,
    workflowCompletedAt: workshopPackageVersionWorkflows.completedAt,
    activeWorkItemId: activeWorkflow.workItemId,
    draftId: workshopAuthoringDrafts.draftId,
    revision: workshopAuthoringDrafts.revision,
    contentHash: workshopAuthoringDrafts.contentHash,
    frozenAt: workshopAuthoringDrafts.frozenAt,
    draftUpdatedAt: workshopAuthoringDrafts.updatedAt,
    baseReleaseVersion: baseRelease.version,
    baseReleasePublishedAt: baseRelease.publishedAt,
    latestReleaseId: latestRelease.releaseId,
    latestReleaseVersion: latestRelease.version,
    latestReleasePublishedAt: latestRelease.publishedAt,
    workItemReleaseId: workItemRelease.releaseId,
    submissionId: workshopSubmissionLineage.submissionId,
    submissionDraftId: workshopSubmissionLineage.draftId,
    submissionRevision: workshopSubmissionLineage.revision,
    submissionSnapshotId: workshopSubmissionLineage.snapshotId,
    submissionSnapshotHash: workshopSubmissionLineage.snapshotHash,
    submissionValidationRunId: workshopSubmissionLineage.validationRunId,
    submissionRulesetVersion: workshopSubmissionLineage.rulesetVersion,
    submissionReportHash: workshopSubmissionLineage.reportHash,
    submissionVersion: workshopSubmissionLineage.version,
    submittedAt: workshopSubmissionLineage.submittedAt,
  }).from(workshopAuthoringDrafts).innerJoin(
    workshopPackageVersionWorkflows,
    eq(
      workshopPackageVersionWorkflows.workItemId,
      workshopAuthoringDrafts.workItemId,
    ),
  ).innerJoin(
    workshopPackages,
    eq(
      workshopPackages.packageRecordId,
      workshopPackageVersionWorkflows.packageRecordId,
    ),
  ).leftJoin(
    activeWorkflow,
    and(
      eq(activeWorkflow.packageRecordId, workshopPackages.packageRecordId),
      isNull(activeWorkflow.completedAt),
    ),
  ).leftJoin(
    baseRelease,
    and(
      eq(baseRelease.packageRecordId, workshopPackages.packageRecordId),
      eq(baseRelease.releaseId, workshopPackageVersionWorkflows.baseReleaseId),
    ),
  ).leftJoin(
    latestRelease,
    and(
      eq(latestRelease.packageRecordId, workshopPackages.packageRecordId),
      eq(latestRelease.semverRank, 1),
    ),
  ).leftJoin(
    workItemRelease,
    and(
      eq(workItemRelease.packageRecordId, workshopPackages.packageRecordId),
      eq(workItemRelease.workItemId, workshopPackageVersionWorkflows.workItemId),
    ),
  ).leftJoin(
    workshopSubmissionLineage,
    eq(workshopSubmissionLineage.workItemId, workshopPackageVersionWorkflows.workItemId),
  ).where(and(
    eq(workshopAuthoringDrafts.draftId, draftId),
    authoringPackageAccessCondition(actor),
  )).limit(1));

  return row ?? null;
});

export const loadAuthoringDraftContext = Effect.fn('editor.load-authoring-draft-context')(function* (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
): Effect.fn.Return<LoadedAuthoringDraftContext | null, unknown> {
  const row = yield* readAuthoringDraftContextRow(transaction, actor, draftId);
  if (
    !row?.packageId
    || !canReadPackage(actor, row.packageType, row.ownerProfileId)
  ) {
    return null;
  }
  if (
    row.baseReleaseId !== null
    && (!row.baseReleaseVersion || !row.baseReleasePublishedAt)
  ) {
    return authoringReadIntegrityFailure('Workshop Draft base release is missing');
  }
  assertAuthoringDraftFreezeByWorkflow(row.workflowStatus, row.frozenAt);
  if (row.workflowStatus === 'published' && row.workItemReleaseId === null) {
    return authoringReadIntegrityFailure('Published Workshop workflow has no release');
  }
  if (row.workflowStatus !== 'published' && row.workItemReleaseId !== null) {
    return authoringReadIntegrityFailure('Non-published Workshop workflow has a release');
  }
  return { actor, row };
});
