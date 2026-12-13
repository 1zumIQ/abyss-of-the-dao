import 'server-only';

import type { WorkshopAuthoringMode } from '@daoyuan/editor/authoring/domain';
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

export type AuthoringWorkItemStatus =
  | 'draft'
  | 'awaiting_review'
  | 'rejected'
  | 'approved'
  | 'published';

export type AuthoringDraftContextRow = Readonly<{
  packageRecordId: string;
  packageId: string | null;
  packageType: WorkshopPackageType;
  authoringMode: WorkshopAuthoringMode;
  slug: string;
  ownerProfileId: string | null;
  firstPublishedAt: Date | null;
  deletedAt: Date | null;
  workItemId: string;
  workflowStatus: AuthoringWorkItemStatus;
  baseReleaseId: string | null;
  revisedFromSubmissionId: string | null;
  workflowCompletedAt: Date | null;
  activeWorkItemId: string | null;
  draftId: string;
  revision: number;
  contentHash: string;
  frozenAt: Date | null;
  draftUpdatedAt: Date;
  baseReleaseVersion: string | null;
  baseReleasePublishedAt: Date | null;
  latestReleaseId: string | null;
  latestReleaseVersion: string | null;
  latestReleasePublishedAt: Date | null;
  workItemReleaseId: string | null;
  submissionId: string | null;
  submissionDraftId: string | null;
  submissionRevision: number | null;
  submissionSnapshotId: string | null;
  submissionSnapshotHash: string | null;
  submissionValidationRunId: string | null;
  submissionRulesetVersion: string | null;
  submissionReportHash: string | null;
  submissionVersion: string | null;
  submittedAt: Date | null;
}>;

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
    Effect.catchDefect(Effect.fail),
    Effect.catchIf(
      (error) => error instanceof AuthoringDraftSliceIntegrityError,
      (error) => Effect.sync(() => authoringReadIntegrityFailure(
        'The requested Workshop Draft content is not current-readable',
        { cause: error },
      )),
    ),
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

export function canMutateAuthoringPackage(
  actor: WorkshopActor,
  packageType: WorkshopPackageType,
): boolean {
  return hasWorkshopCapability(
    actor,
    packageType === 'dlc' ? 'manage_dlc' : 'edit_owned_mod',
  );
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

export const loadAuthoringDraftContext = Effect.fn('editor.load-authoring-draft-context')(function* (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
): Effect.fn.Return<LoadedAuthoringDraftContext | null, unknown> {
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

  if (!row) return null;
  const typedRow = row as AuthoringDraftContextRow;
  if (
    !typedRow.packageId
    || !canReadPackage(actor, typedRow.packageType, typedRow.ownerProfileId)
  ) {
    return null;
  }
  if (
    typedRow.baseReleaseId !== null
    && (!typedRow.baseReleaseVersion || !typedRow.baseReleasePublishedAt)
  ) {
    return authoringReadIntegrityFailure('Workshop Draft base release is missing');
  }
  assertAuthoringDraftFreezeByWorkflow(typedRow.workflowStatus, typedRow.frozenAt);
  if (typedRow.workflowStatus === 'published' && typedRow.workItemReleaseId === null) {
    return authoringReadIntegrityFailure('Published Workshop workflow has no release');
  }
  if (typedRow.workflowStatus !== 'published' && typedRow.workItemReleaseId !== null) {
    return authoringReadIntegrityFailure('Non-published Workshop workflow has a release');
  }
  return { actor, row: typedRow };
});
