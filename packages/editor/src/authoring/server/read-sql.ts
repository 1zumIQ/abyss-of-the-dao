import 'server-only';

import { hasWorkshopCapability } from '@daoyuan/workshop-governance/identity/domain/authorization';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain/contracts';
import { workshopPackageVersionWorkflows } from '@daoyuan/database/workshop/schema';
import { workshopPackages } from '@daoyuan/database/workshop/schema';
import {
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleases,
} from '@daoyuan/database/workshop/schema';
import { workshopSubmissions } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { eq, sql, type SQL } from 'drizzle-orm';

export function authoringPackageAccessCondition(actor: WorkshopActor): SQL {
  const modAccess = hasWorkshopCapability(actor, 'edit_any_mod')
    ? sql`${workshopPackages.type} = 'mod'`
    : sql`${workshopPackages.type} = 'mod'
      and ${workshopPackages.ownerProfileId} = ${actor.profileId}`;
  if (hasWorkshopCapability(actor, 'manage_dlc')) {
    return sql`((${modAccess}) or ${workshopPackages.type} = 'dlc')`;
  }
  return modAccess;
}

export function latestAuthoringWorkflowSubquery(
  transaction: WorkshopDatabaseTransaction,
  condition?: SQL,
) {
  return transaction.select({
    workItemId: workshopPackageVersionWorkflows.workItemId,
    packageRecordId: workshopPackageVersionWorkflows.packageRecordId,
    status: workshopPackageVersionWorkflows.status,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
    completedAt: workshopPackageVersionWorkflows.completedAt,
    createdAt: workshopPackageVersionWorkflows.createdAt,
    updatedAt: workshopPackageVersionWorkflows.updatedAt,
    selectionRank: sql<number>`row_number() over (
      partition by ${workshopPackageVersionWorkflows.packageRecordId}
      order by
        case when ${workshopPackageVersionWorkflows.completedAt} is null then 0 else 1 end,
        ${workshopPackageVersionWorkflows.createdAt} desc,
        ${workshopPackageVersionWorkflows.workItemId} desc
    )`.as('workflow_selection_rank'),
  }).from(workshopPackageVersionWorkflows).where(condition).as('authoring_selected_workflows');
}

export function latestAuthoringReleaseSubquery(
  transaction: WorkshopDatabaseTransaction,
  condition?: SQL,
) {
  return transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    packageRecordId: workshopPackageReleases.packageRecordId,
    version: workshopPackageReleases.version,
    publishedAt: workshopPackageReleases.publishedAt,
    semverRank: sql<number>`row_number() over (
      partition by ${workshopPackageReleases.packageRecordId}
      order by
        split_part(${workshopPackageReleases.version}, '.', 1)::numeric desc,
        split_part(${workshopPackageReleases.version}, '.', 2)::numeric desc,
        split_part(${workshopPackageReleases.version}, '.', 3)::numeric desc
    )`.as('semver_rank'),
  }).from(workshopPackageReleases).where(condition).as('authoring_latest_releases');
}

export function authoringWorkItemReleaseSubquery(
  transaction: WorkshopDatabaseTransaction,
) {
  return transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    packageRecordId: workshopPackageReleases.packageRecordId,
    workItemId: workshopSubmissions.workItemId,
  }).from(workshopPackageReleases).innerJoin(
    workshopPackageReleaseAuthoringSnapshots,
    eq(
      workshopPackageReleaseAuthoringSnapshots.releaseId,
      workshopPackageReleases.releaseId,
    ),
  ).innerJoin(
    workshopSubmissions,
    eq(
      workshopSubmissions.submissionId,
      workshopPackageReleaseAuthoringSnapshots.sourceSubmissionId,
    ),
  ).as('authoring_work_item_releases');
}
