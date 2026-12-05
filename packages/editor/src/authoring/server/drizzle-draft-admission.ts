import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopPackages,
  workshopPackageVersionWorkflows,
} from '@daoyuan/database/workshop/schema';
import { readMaterializedAuthoringDraft } from '@daoyuan/editor/drafts/drizzle-draft-slices';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';

type Transaction = WorkshopDatabaseTransaction;

/** Where a Draft lives, found without locks. */
type LocatedDraft = Readonly<{
  draftId: string;
  workItemId: string;
  packageRecordId: string;
}>;

type LockedDraftPackage = Readonly<{ packageRecordId: string }>;

/** An unfrozen Draft whose version workflow is still in draft. */
function editableDraft() {
  return and(
    isNull(workshopAuthoringDrafts.frozenAt),
    eq(workshopPackageVersionWorkflows.status, 'draft'),
  );
}

async function locateDraft(
  transaction: Transaction,
  draftId: string,
): Promise<LocatedDraft | null> {
  const [located] = await transaction.select({
    draftId: workshopAuthoringDrafts.draftId,
    workItemId: workshopPackageVersionWorkflows.workItemId,
    packageRecordId: workshopPackages.packageRecordId,
  }).from(workshopAuthoringDrafts).innerJoin(
    workshopPackageVersionWorkflows,
    eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId),
  ).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopPackageVersionWorkflows.packageRecordId),
  ).where(eq(workshopAuthoringDrafts.draftId, draftId));
  return located ?? null;
}

/** Locks the located Draft's package unless it was deleted; first in the package -> workflow -> Draft order. */
async function lockDraftPackage(transaction: Transaction, located: LocatedDraft) {
  const [lockedPackage] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
  }).from(workshopPackages).where(and(
    eq(workshopPackages.packageRecordId, located.packageRecordId),
    isNull(workshopPackages.deletedAt),
  )).for('update');
  return lockedPackage ?? null;
}

/**
 * Locks the Draft's version workflow and then the Draft, under its package's
 * lock. A caller takes any locks it keeps between the package and the
 * workflow before this call.
 */
async function lockDraftWorkItem(
  transaction: Transaction,
  located: LocatedDraft,
  lockedPackage: LockedDraftPackage,
) {
  const [workflow] = await transaction.select({
    workItemId: workshopPackageVersionWorkflows.workItemId,
    status: workshopPackageVersionWorkflows.status,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
  }).from(workshopPackageVersionWorkflows).where(and(
    eq(workshopPackageVersionWorkflows.workItemId, located.workItemId),
    eq(workshopPackageVersionWorkflows.packageRecordId, lockedPackage.packageRecordId),
  )).for('update');
  if (!workflow) return null;
  const [draft] = await transaction.select({
    draftId: workshopAuthoringDrafts.draftId,
    revision: workshopAuthoringDrafts.revision,
    contentHash: workshopAuthoringDrafts.contentHash,
    payloadBytes: workshopAuthoringDrafts.payloadBytes,
    frozenAt: workshopAuthoringDrafts.frozenAt,
  }).from(workshopAuthoringDrafts).where(and(
    eq(workshopAuthoringDrafts.draftId, located.draftId),
    eq(workshopAuthoringDrafts.workItemId, workflow.workItemId),
  )).for('update');
  if (!draft) return null;
  const { frozenAt, ...current } = draft;
  return { workflow, draft: { ...current, frozen: frozenAt !== null } };
}

async function readDraftState(transaction: Transaction, draftId: string) {
  const [draft] = await transaction.select({
    draftId: workshopAuthoringDrafts.draftId,
    workItemId: workshopAuthoringDrafts.workItemId,
    revision: workshopAuthoringDrafts.revision,
    contentHash: workshopAuthoringDrafts.contentHash,
    frozenAt: workshopAuthoringDrafts.frozenAt,
  }).from(workshopAuthoringDrafts).where(eq(workshopAuthoringDrafts.draftId, draftId));
  if (!draft) return null;
  const { frozenAt, ...current } = draft;
  return { ...current, frozen: frozenAt !== null };
}

/** Materializes the Draft's current content; read under its lock to admit that content. */
async function readMaterializedDraft(transaction: Transaction, draftId: string) {
  const [row] = await transaction.select({
    draftId: workshopAuthoringDrafts.draftId,
    revision: workshopAuthoringDrafts.revision,
    contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
    contentHash: workshopAuthoringDrafts.contentHash,
    payloadBytes: workshopAuthoringDrafts.payloadBytes,
    baseContentHash: workshopAuthoringDrafts.baseContentHash,
    basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
  }).from(workshopAuthoringDrafts).where(eq(workshopAuthoringDrafts.draftId, draftId));
  if (!row) throw new Error('The Authoring Draft to materialize does not exist');
  return readMaterializedAuthoringDraft(transaction, row);
}

async function readEditableDraftIds(
  transaction: Transaction,
  draftIds: readonly string[],
): Promise<ReadonlySet<string>> {
  if (draftIds.length === 0) return new Set();
  const rows = await transaction.select({ draftId: workshopAuthoringDrafts.draftId })
    .from(workshopAuthoringDrafts).innerJoin(
      workshopPackageVersionWorkflows,
      eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId),
    ).where(and(inArray(workshopAuthoringDrafts.draftId, [...draftIds]), editableDraft()));
  return new Set(rows.map(({ draftId }) => draftId));
}

/**
 * Locks those of the Drafts that are still editable, skipping any Draft
 * another transaction holds, and returns the locked IDs. It never waits, so
 * it may follow locks taken in any order.
 */
async function tryLockEditableDrafts(
  transaction: Transaction,
  draftIds: readonly string[],
): Promise<ReadonlySet<string>> {
  if (draftIds.length === 0) return new Set();
  const rows = await transaction.select({ draftId: workshopAuthoringDrafts.draftId })
    .from(workshopAuthoringDrafts).innerJoin(
      workshopPackageVersionWorkflows,
      eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId),
    ).where(and(inArray(workshopAuthoringDrafts.draftId, [...new Set(draftIds)]), editableDraft()))
    .orderBy(asc(workshopAuthoringDrafts.draftId))
    .for('update', { of: workshopAuthoringDrafts, skipLocked: true });
  return new Set(rows.map(({ draftId }) => draftId));
}

/** The Draft's private image references, by asset. */
async function readPrivateImageReferences(transaction: Transaction, draftId: string) {
  return await transaction.select({
    assetId: workshopDraftPrivateImageReferences.assetId,
    packageRecordId: workshopDraftPrivateImageReferences.packageRecordId,
    privateObjectId: workshopDraftPrivateImageReferences.privateObjectId,
  }).from(workshopDraftPrivateImageReferences).where(eq(
    workshopDraftPrivateImageReferences.draftId,
    draftId,
  )).orderBy(asc(workshopDraftPrivateImageReferences.assetId));
}

async function deletePrivateImageReferences(transaction: Transaction, draftId: string) {
  await transaction.delete(workshopDraftPrivateImageReferences).where(eq(
    workshopDraftPrivateImageReferences.draftId,
    draftId,
  ));
}

/** Freezes the Draft exactly at the revision and content a Submission admits; false if it changed or is frozen. */
async function freezeDraft(
  transaction: Transaction,
  draft: Readonly<{ draftId: string; revision: number; contentHash: string }>,
): Promise<boolean> {
  const [frozen] = await transaction.update(workshopAuthoringDrafts).set({
    frozenAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopAuthoringDrafts.draftId, draft.draftId),
    eq(workshopAuthoringDrafts.revision, draft.revision),
    eq(workshopAuthoringDrafts.contentHash, draft.contentHash),
    isNull(workshopAuthoringDrafts.frozenAt),
  )).returning({ draftId: workshopAuthoringDrafts.draftId });
  return frozen !== undefined;
}

/**
 * Authoring's Draft rows as capabilities that admit work against a Draft read
 * and lock them, always in the caller's transaction. Locks follow the
 * package -> workflow -> Draft order: locateDraft, lockDraftPackage, any
 * locks the caller keeps between package and workflow, then
 * lockDraftWorkItem.
 */
export const drizzleDraftAdmission = Object.freeze({
  locateDraft,
  lockDraftPackage,
  lockDraftWorkItem,
  readDraftState,
  readMaterializedDraft,
  readEditableDraftIds,
  tryLockEditableDrafts,
  readPrivateImageReferences,
  deletePrivateImageReferences,
  freezeDraft,
});
