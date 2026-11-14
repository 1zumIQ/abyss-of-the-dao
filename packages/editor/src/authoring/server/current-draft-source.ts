import 'server-only';

import { and, eq, isNull } from 'drizzle-orm';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';

import type { AuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import {
  readMaterializedAuthoringDraft,
} from '@daoyuan/editor/drafts/drizzle-draft-slices';
import {
  hasWorkshopPackageMutationCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopAuthoringDrafts,
  workshopPackages,
  workshopPackageVersionWorkflows,
} from '@daoyuan/database/workshop/schema';

export type CurrentDraftSource = Readonly<{
  draftId: string;
  revision: number;
  packageRecordId: string;
  packageId: string;
  packageType: WorkshopPackageType;
  ownerProfileId: string | null;
  baseReleaseId: string | null;
  draft: AuthoringDraftData;
}>;

export class CurrentDraftSourceIntegrityError extends Error {
  constructor(options?: ErrorOptions) {
    super('The current Workshop Draft failed storage integrity validation', options);
    // Telemetry groups this failure by its shipped name.
    this.name = 'WorkshopAuthoringCurrentDraftSourceIntegrityError';
  }
}

export function canReadCurrentDraft(
  actor: WorkshopActor,
  source: CurrentDraftSource,
): boolean {
  return hasWorkshopPackageMutationCapability(
    actor,
    source.packageType,
    source.ownerProfileId,
    'edit_owned_mod',
  );
}

export async function readCurrentDraftSource(
  transaction: WorkshopDatabaseTransaction,
  draftId: string,
): Promise<CurrentDraftSource | null> {
  const [row] = await transaction.select({
    draftId: workshopAuthoringDrafts.draftId,
    revision: workshopAuthoringDrafts.revision,
    contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
    contentHash: workshopAuthoringDrafts.contentHash,
    payloadBytes: workshopAuthoringDrafts.payloadBytes,
    baseContentHash: workshopAuthoringDrafts.baseContentHash,
    basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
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
  ).where(and(
    eq(workshopAuthoringDrafts.draftId, draftId),
    isNull(workshopPackages.deletedAt),
  )).limit(1);
  if (!row) return null;
  if (row.packageId === null) {
    throw new CurrentDraftSourceIntegrityError();
  }
  try {
    const decoded = await readMaterializedAuthoringDraft(transaction, row);
    return Object.freeze({
      draftId: row.draftId,
      revision: row.revision,
      packageRecordId: row.packageRecordId,
      packageId: row.packageId,
      packageType: row.packageType,
      ownerProfileId: row.ownerProfileId,
      baseReleaseId: row.baseReleaseId,
      draft: decoded.data,
    });
  } catch (error) {
    throw new CurrentDraftSourceIntegrityError({ cause: error });
  }
}
