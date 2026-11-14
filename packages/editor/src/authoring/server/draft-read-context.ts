import 'server-only';

import type { WorkshopAuthoringMode } from '@daoyuan/editor/authoring/domain';
import {
  readAuthoringDraftProjections,
  type AuthoringDraftReadProjection,
  type AuthoringDraftReadSelection,
} from '@daoyuan/editor/drafts/draft-read-projection';
import { AuthoringDraftSliceIntegrityError } from '@daoyuan/editor/drafts/draft-slice-storage';
import { hasWorkshopCapability, hasWorkshopPackageMutationCapability } from '@daoyuan/workshop-governance/identity/domain/authorization';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain/contracts';
import {
  workshopAuthoringDrafts,
  workshopPackageVersionWorkflows,
} from '@daoyuan/database/workshop/schema';
import { workshopPackages } from '@daoyuan/database/workshop/schema';
import { workshopPackageReleases } from '@daoyuan/database/workshop/schema';
import { workshopSubmissionLineage } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import {
  assertWorkshopBrowserJsonSize,
  WorkshopBrowserJsonResponseTooLargeError,
} from '@daoyuan/workshop-client/server/browser-json';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import {
  WORKSHOP_AUTHORING_READ_RESPONSE_MAX_BYTES,
  WorkshopAuthoringReadModelError,
} from './read-model';
import {
  authoringPackageAccessCondition,
  authoringWorkItemReleaseSubquery,
  latestAuthoringReleaseSubquery,
} from './read-sql';

export type AuthoringPackageType = 'dlc' | 'mod';
export type AuthoringWorkItemStatus =
  | 'draft'
  | 'awaiting_review'
  | 'rejected'
  | 'approved'
  | 'published';

export type AuthoringDraftContextRow = Readonly<{
  packageRecordId: string;
  packageId: string | null;
  packageType: AuthoringPackageType;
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

export async function loadAuthoringDraftProjection(
  transaction: WorkshopDatabaseTransaction,
  context: LoadedAuthoringDraftContext,
  selection: AuthoringDraftReadSelection,
): Promise<AuthoringDraftReadProjection> {
  return runFailurePhase('draft_projection', async () => {
    try {
      const projections = await readAuthoringDraftProjections(
        transaction,
        [context.row.draftId],
        selection,
      );
      const projection = projections.get(context.row.draftId);
      if (!projection || projection.revision !== context.row.revision) {
        return authoringReadIntegrityFailure('Workshop Draft projection revision does not match');
      }
      return projection;
    } catch (error) {
      if (!(error instanceof AuthoringDraftSliceIntegrityError)) throw error;
      return authoringReadIntegrityFailure(
        'The requested Workshop Draft content is not current-readable',
        { cause: error },
      );
    }
  });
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

export function boundedAuthoringResponse<Result>(section: string, result: Result): Result {
  try {
    assertWorkshopBrowserJsonSize(
      { schemaVersion: 1, data: result },
      WORKSHOP_AUTHORING_READ_RESPONSE_MAX_BYTES,
    );
  } catch (error) {
    if (!(error instanceof WorkshopBrowserJsonResponseTooLargeError)) throw error;
    throw new WorkshopAuthoringReadModelError(
      'AUTHORING_SECTION_TOO_LARGE',
      `Workshop editor ${section} response exceeds its safe response limit`,
      { cause: error },
    );
  }
  return result;
}

/**
 * Owners read their own MOD Drafts whatever their account status: a ban
 * disables writes, not reading what they authored. DLC and cross-author reads
 * need an active capability.
 */
function canReadPackage(
  actor: WorkshopActor,
  packageType: AuthoringPackageType,
  ownerProfileId: string | null,
): boolean {
  if (packageType === 'dlc') return hasWorkshopCapability(actor, 'manage_dlc');
  return ownerProfileId === actor.profileId
    || hasWorkshopPackageMutationCapability(actor, packageType, ownerProfileId, 'edit_owned_mod');
}

export function canMutateAuthoringPackage(
  actor: WorkshopActor,
  packageType: AuthoringPackageType,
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

export async function loadAuthoringDraftContext(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
): Promise<LoadedAuthoringDraftContext | null> {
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

  const [row] = await transaction.select({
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
  )).limit(1);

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
}
