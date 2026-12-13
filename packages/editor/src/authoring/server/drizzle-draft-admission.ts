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
import * as Effect from 'effect/Effect';
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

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

const locateDraft = Effect.fn('editor.locate-draft')(function* (
  transaction: Transaction,
  draftId: string,
): Effect.fn.Return<LocatedDraft | null, unknown> {
  const [located] = yield* awaitPort(transaction.select({
    draftId: workshopAuthoringDrafts.draftId,
    workItemId: workshopPackageVersionWorkflows.workItemId,
    packageRecordId: workshopPackages.packageRecordId,
  }).from(workshopAuthoringDrafts).innerJoin(
    workshopPackageVersionWorkflows,
    eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId),
  ).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopPackageVersionWorkflows.packageRecordId),
  ).where(eq(workshopAuthoringDrafts.draftId, draftId)));
  return located ?? null;
});

/** The Draft's package unless it was deleted, read without locks. */
const readDraftPackage = Effect.fn('editor.read-draft-package')(function* (transaction: Transaction, draftId: string) {
  const [draftPackage] = yield* awaitPort(transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
  }).from(workshopAuthoringDrafts).innerJoin(
    workshopPackageVersionWorkflows,
    eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId),
  ).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopPackageVersionWorkflows.packageRecordId),
  ).where(and(
    eq(workshopAuthoringDrafts.draftId, draftId),
    isNull(workshopPackages.deletedAt),
  )).limit(1));
  return draftPackage ?? null;
});

/** Locks a Draft's package unless it was deleted; first in the package -> workflow -> Draft order. */
const lockDraftPackage = Effect.fn('editor.lock-draft-package')(function* (transaction: Transaction, draft: LockedDraftPackage) {
  const [lockedPackage] = yield* awaitPort(transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
  }).from(workshopPackages).where(and(
    eq(workshopPackages.packageRecordId, draft.packageRecordId),
    isNull(workshopPackages.deletedAt),
  )).for('update'));
  return lockedPackage ?? null;
});

/** Locks the Draft under its workflow's lock; when editableOnly, only while it is unfrozen. */
const lockDraftRow = Effect.fn('editor.lock-draft-row')(function* (
  transaction: Transaction,
  draft: Readonly<{ draftId: string; workItemId: string }>,
  editableOnly: boolean,
) {
  const [locked] = yield* awaitPort(transaction.select({
    draftId: workshopAuthoringDrafts.draftId,
    revision: workshopAuthoringDrafts.revision,
    contentHash: workshopAuthoringDrafts.contentHash,
    payloadBytes: workshopAuthoringDrafts.payloadBytes,
    frozenAt: workshopAuthoringDrafts.frozenAt,
  }).from(workshopAuthoringDrafts).where(and(
    eq(workshopAuthoringDrafts.draftId, draft.draftId),
    eq(workshopAuthoringDrafts.workItemId, draft.workItemId),
    editableOnly ? isNull(workshopAuthoringDrafts.frozenAt) : undefined,
  )).for('update'));
  if (!locked) return null;
  const { frozenAt, ...current } = locked;
  return { ...current, frozen: frozenAt !== null };
});

/**
 * Locks the located Draft's version workflow and then the Draft, under its
 * package's lock; when editableOnly, the workflow only while it is in draft
 * and the Draft only while it is unfrozen.
 */
const lockWorkItem = Effect.fn('editor.lock-work-item')(function* (
  transaction: Transaction,
  located: LocatedDraft,
  lockedPackage: LockedDraftPackage,
  editableOnly: boolean,
) {
  const [workflow] = yield* awaitPort(transaction.select({
    workItemId: workshopPackageVersionWorkflows.workItemId,
    status: workshopPackageVersionWorkflows.status,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
  }).from(workshopPackageVersionWorkflows).where(and(
    eq(workshopPackageVersionWorkflows.workItemId, located.workItemId),
    eq(workshopPackageVersionWorkflows.packageRecordId, lockedPackage.packageRecordId),
    editableOnly ? eq(workshopPackageVersionWorkflows.status, 'draft') : undefined,
  )).for('update'));
  if (!workflow) return null;
  const draft = yield* lockDraftRow(
    transaction,
    { draftId: located.draftId, workItemId: workflow.workItemId },
    editableOnly,
  );
  return draft ? { workflow, draft } : null;
});

/**
 * Locks the Draft's version workflow and then the Draft, under its package's
 * lock. A caller takes any locks it keeps between the package and the
 * workflow before this call.
 */
const lockDraftWorkItem = Effect.fn('editor.lock-draft-work-item')(function* (
  transaction: Transaction,
  located: LocatedDraft,
  lockedPackage: LockedDraftPackage,
) {
  return yield* lockWorkItem(transaction, located, lockedPackage, false);
});

/**
 * As lockDraftWorkItem, but locks the workflow only while it is in draft and
 * the Draft only while it is unfrozen; false when either is not editable.
 */
const lockEditableDraftWorkItem = Effect.fn('editor.lock-editable-draft-work-item')(function* (
  transaction: Transaction,
  located: LocatedDraft,
  lockedPackage: LockedDraftPackage,
): Effect.fn.Return<boolean, unknown> {
  return (yield* lockWorkItem(transaction, located, lockedPackage, true)) !== null;
});

/**
 * For a caller that recorded a Draft and its package instead of locating it:
 * under the package's lock, locks the Draft's version workflow while the
 * Draft is editable in that package, then the Draft.
 */
const lockEditableDraftOfPackage = Effect.fn('editor.lock-editable-draft-of-package')(function* (
  transaction: Transaction,
  draft: Readonly<{ draftId: string; packageRecordId: string }>,
): Effect.fn.Return<boolean, unknown> {
  const [workflow] = yield* awaitPort(transaction.select({ workItemId: workshopPackageVersionWorkflows.workItemId })
    .from(workshopPackageVersionWorkflows).innerJoin(
      workshopAuthoringDrafts,
      eq(workshopAuthoringDrafts.workItemId, workshopPackageVersionWorkflows.workItemId),
    ).where(and(
      eq(workshopPackageVersionWorkflows.packageRecordId, draft.packageRecordId),
      eq(workshopAuthoringDrafts.draftId, draft.draftId),
      editableDraft(),
    )).for('update', { of: workshopPackageVersionWorkflows }));
  if (!workflow) return false;
  return (yield* lockDraftRow(
    transaction,
    { draftId: draft.draftId, workItemId: workflow.workItemId },
    true,
  )) !== null;
});

const readDraftState = Effect.fn('editor.read-draft-state')(function* (transaction: Transaction, draftId: string) {
  const [draft] = yield* awaitPort(transaction.select({
    draftId: workshopAuthoringDrafts.draftId,
    workItemId: workshopAuthoringDrafts.workItemId,
    revision: workshopAuthoringDrafts.revision,
    contentHash: workshopAuthoringDrafts.contentHash,
    frozenAt: workshopAuthoringDrafts.frozenAt,
  }).from(workshopAuthoringDrafts).where(eq(workshopAuthoringDrafts.draftId, draftId)));
  if (!draft) return null;
  const { frozenAt, ...current } = draft;
  return { ...current, frozen: frozenAt !== null };
});

/** Materializes the Draft's current content; read under its lock to admit that content. */
const readMaterializedDraft = Effect.fn('editor.read-materialized-draft')(function* (transaction: Transaction, draftId: string) {
  const [row] = yield* awaitPort(transaction.select({
    draftId: workshopAuthoringDrafts.draftId,
    revision: workshopAuthoringDrafts.revision,
    contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
    contentHash: workshopAuthoringDrafts.contentHash,
    payloadBytes: workshopAuthoringDrafts.payloadBytes,
    baseContentHash: workshopAuthoringDrafts.baseContentHash,
    basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
  }).from(workshopAuthoringDrafts).where(eq(workshopAuthoringDrafts.draftId, draftId)));
  if (!row) throw new Error('The Authoring Draft to materialize does not exist');
  return yield* awaitPort(readMaterializedAuthoringDraft(transaction, row));
});

const readEditableDraftIds = Effect.fn('editor.read-editable-draft-ids')(function* (
  transaction: Transaction,
  draftIds: readonly string[],
): Effect.fn.Return<ReadonlySet<string>, unknown> {
  if (draftIds.length === 0) return new Set();
  const rows = yield* awaitPort(transaction.select({ draftId: workshopAuthoringDrafts.draftId })
    .from(workshopAuthoringDrafts).innerJoin(
      workshopPackageVersionWorkflows,
      eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId),
    ).where(and(inArray(workshopAuthoringDrafts.draftId, [...draftIds]), editableDraft())));
  return new Set(rows.map(({ draftId }) => draftId));
});

/**
 * Locks those of the Drafts that are still editable, skipping any Draft
 * another transaction holds, and returns the locked IDs. It never waits, so
 * it may follow locks taken in any order.
 */
const tryLockEditableDrafts = Effect.fn('editor.try-lock-editable-drafts')(function* (
  transaction: Transaction,
  draftIds: readonly string[],
): Effect.fn.Return<ReadonlySet<string>, unknown> {
  if (draftIds.length === 0) return new Set();
  const rows = yield* awaitPort(transaction.select({ draftId: workshopAuthoringDrafts.draftId })
    .from(workshopAuthoringDrafts).innerJoin(
      workshopPackageVersionWorkflows,
      eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId),
    ).where(and(inArray(workshopAuthoringDrafts.draftId, [...new Set(draftIds)]), editableDraft()))
    .orderBy(asc(workshopAuthoringDrafts.draftId))
    .for('update', { of: workshopAuthoringDrafts, skipLocked: true }));
  return new Set(rows.map(({ draftId }) => draftId));
});

/** The Draft's private image references, by asset. */
const readPrivateImageReferences = Effect.fn('editor.read-private-image-references')(function* (transaction: Transaction, draftId: string) {
  return yield* awaitPort(transaction.select({
    assetId: workshopDraftPrivateImageReferences.assetId,
    packageRecordId: workshopDraftPrivateImageReferences.packageRecordId,
    privateObjectId: workshopDraftPrivateImageReferences.privateObjectId,
  }).from(workshopDraftPrivateImageReferences).where(eq(
    workshopDraftPrivateImageReferences.draftId,
    draftId,
  )).orderBy(asc(workshopDraftPrivateImageReferences.assetId)));
});

const deletePrivateImageReferences = Effect.fn('editor.delete-private-image-references')(function* (transaction: Transaction, draftId: string) {
  yield* awaitPort(transaction.delete(workshopDraftPrivateImageReferences).where(eq(
    workshopDraftPrivateImageReferences.draftId,
    draftId,
  )));
});

/** Freezes the Draft exactly at the revision and content a Submission admits; false if it changed or is frozen. */
const freezeDraft = Effect.fn('editor.freeze-draft')(function* (
  transaction: Transaction,
  draft: Readonly<{ draftId: string; revision: number; contentHash: string }>,
): Effect.fn.Return<boolean, unknown> {
  const [frozen] = yield* awaitPort(transaction.update(workshopAuthoringDrafts).set({
    frozenAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopAuthoringDrafts.draftId, draft.draftId),
    eq(workshopAuthoringDrafts.revision, draft.revision),
    eq(workshopAuthoringDrafts.contentHash, draft.contentHash),
    isNull(workshopAuthoringDrafts.frozenAt),
  )).returning({ draftId: workshopAuthoringDrafts.draftId }));
  return frozen !== undefined;
});

/**
 * Authoring's Draft rows as capabilities that admit work against a Draft read
 * and lock them, always in the caller's transaction. Locks follow the
 * package -> workflow -> Draft order: locateDraft, lockDraftPackage, any
 * locks the caller keeps between package and workflow, then
 * lockDraftWorkItem, lockEditableDraftWorkItem or, for a caller that recorded
 * only the Draft and its package, lockEditableDraftOfPackage.
 */
export const drizzleDraftAdmission = Object.freeze({
  locateDraft: promiseFunction(locateDraft),
  readDraftPackage: promiseFunction(readDraftPackage),
  lockDraftPackage: promiseFunction(lockDraftPackage),
  lockDraftWorkItem: promiseFunction(lockDraftWorkItem),
  lockEditableDraftWorkItem: promiseFunction(lockEditableDraftWorkItem),
  lockEditableDraftOfPackage: promiseFunction(lockEditableDraftOfPackage),
  readDraftState: promiseFunction(readDraftState),
  readMaterializedDraft: promiseFunction(readMaterializedDraft),
  readEditableDraftIds: promiseFunction(readEditableDraftIds),
  tryLockEditableDrafts: promiseFunction(tryLockEditableDrafts),
  readPrivateImageReferences: promiseFunction(readPrivateImageReferences),
  deletePrivateImageReferences: promiseFunction(deletePrivateImageReferences),
  freezeDraft: promiseFunction(freezeDraft),
});
