import 'server-only';

import type { ResetDraftCommandV1 } from '@daoyuan/editor/authoring/domain/contracts';
import { readAuthoringDraftSlice, type AuthoringDraftSliceAddressV2 } from '@daoyuan/domain/mod-content/draft-slices';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { scheduleAssetGcCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import {
  workshopDraftPrivateImageReferences, workshopPackages, workshopPackageVersionWorkflows,
  workshopPrivateImageObjects, workshopPackageReleases,
} from '@daoyuan/database/workshop/schema';
import { transitionDisposablePrivateImageToPendingDelete } from '@daoyuan/assets/server/private-image-gc-transition';
import { requireWorkshopCapability, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { v7 as uuidV7 } from 'uuid';

import { applyDraftUpdate } from './drizzle-draft-write';
import { unwrapWorkshopAuthoringPersistenceResult } from './persistence';
import { readPackageReleaseDraft } from './release-draft';
import { latestAuthoringReleaseSubquery } from './read-sql';

/** Restores only this mutable aggregate; immutable releases and snapshots are read-only inputs. */
export async function resetWorkshopDraftToRelease(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ResetDraftCommandV1,
) {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  const { draftId, packageRecordId, expectedRevision, expectedReleaseId } = command.data;
  // Preserve the common package -> usage -> workflow -> draft -> object lock order.
  const preliminary = await transaction.select({
    assetId: workshopDraftPrivateImageReferences.assetId,
    privateObjectId: workshopDraftPrivateImageReferences.privateObjectId,
    ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
  }).from(workshopDraftPrivateImageReferences).innerJoin(workshopPrivateImageObjects,
    eq(workshopPrivateImageObjects.privateObjectId, workshopDraftPrivateImageReferences.privateObjectId),
  ).where(eq(workshopDraftPrivateImageReferences.draftId, draftId));
  const cleanupOutboxIds: string[] = [];
  const result = await applyDraftUpdate(transaction, {
    actor, draftId, expectedRevision,
    requiredPrivateUsageProfileIds: preliminary.map(row => row.ownerProfileId),
  }, async ({ transaction: readTransaction, lockedDraft }) => {
    if (lockedDraft.packageRecordId !== packageRecordId) return { ok: false, code: 'DRAFT_NOT_FOUND' };
    const [lineage] = await readTransaction.select({
      packageId: workshopPackages.packageId,
      baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
    }).from(workshopPackageVersionWorkflows).innerJoin(workshopPackages,
      eq(workshopPackages.packageRecordId, workshopPackageVersionWorkflows.packageRecordId),
    ).where(and(
      eq(workshopPackageVersionWorkflows.workItemId, lockedDraft.workItemId),
      eq(workshopPackageVersionWorkflows.packageRecordId, packageRecordId),
      isNull(workshopPackageVersionWorkflows.completedAt),
    ));
    if (!lineage?.packageId || lineage.baseReleaseId !== expectedReleaseId) {
      return { ok: false, code: 'PACKAGE_RELEASE_NOT_FOUND', check: {
        reason: 'release_lineage_mismatch', expected: { releaseId: expectedReleaseId },
        observed: { releaseId: lineage?.baseReleaseId ?? null },
      } };
    }
    const latest = latestAuthoringReleaseSubquery(transaction,
      eq(workshopPackageReleases.packageRecordId, packageRecordId));
    const [published] = await readTransaction.select({ releaseId: latest.releaseId })
      .from(latest).where(eq(latest.semverRank, 1));
    if (published?.releaseId !== expectedReleaseId) return { ok: false, code: 'PACKAGE_RELEASE_NOT_FOUND', check: {
      reason: 'published_release_changed', expected: { releaseId: expectedReleaseId },
      observed: { releaseId: published?.releaseId ?? null },
    } };
    const restored = await readPackageReleaseDraft(readTransaction, {
      packageRecordId, packageId: lineage.packageId, packageType: lockedDraft.packageType,
      releaseId: expectedReleaseId,
    });
    if (!restored) return { ok: false, code: 'PACKAGE_RELEASE_DATA_INVALID' };

    const objectIds = [...new Set(preliminary.map(row => row.privateObjectId))].sort();
    const objects = objectIds.length === 0 ? [] : await readTransaction.select({
      privateObjectId: workshopPrivateImageObjects.privateObjectId,
      ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
    }).from(workshopPrivateImageObjects).where(inArray(workshopPrivateImageObjects.privateObjectId, objectIds))
      .orderBy(asc(workshopPrivateImageObjects.privateObjectId)).for('update');
    const references = await readTransaction.select({
      assetId: workshopDraftPrivateImageReferences.assetId,
      privateObjectId: workshopDraftPrivateImageReferences.privateObjectId,
    }).from(workshopDraftPrivateImageReferences).where(and(
      eq(workshopDraftPrivateImageReferences.draftId, draftId),
      eq(workshopDraftPrivateImageReferences.packageRecordId, packageRecordId),
    )).orderBy(asc(workshopDraftPrivateImageReferences.assetId)).for('update');
    const expectedReferences = new Map(preliminary.map(ref => [ref.assetId, ref]));
    const lockedOwners = new Map(objects.map(object => [object.privateObjectId, object.ownerProfileId]));
    const privateAssets = new Map(Object.entries(lockedDraft.draft.assets).flatMap(([assetId, asset]) => (
      asset.source.kind === 'draft_private' ? [[assetId.slice('asset_'.length), asset.source.privateObjectId] as const] : []
    )));
    if (references.length !== expectedReferences.size || references.length !== privateAssets.size
      || references.some(ref => {
        const before = expectedReferences.get(ref.assetId);
        return !before || ref.privateObjectId !== before.privateObjectId
          || lockedOwners.get(ref.privateObjectId) !== before.ownerProfileId
          || privateAssets.get(ref.assetId) !== ref.privateObjectId;
      })) {
      return { ok: false, code: 'DRAFT_DATA_INVALID' };
    }

    const current = lockedDraft.draft;
    const slices: AuthoringDraftSliceAddressV2[] = [
      { kind: 'basic', itemKey: '' }, { kind: 'relations', itemKey: '' },
      { kind: 'assets', itemKey: '' }, { kind: 'readme', itemKey: '' },
      { kind: 'ordering', itemKey: '' }, { kind: 'opening_presets', itemKey: '' },
      ...[...new Set([...Object.keys(current.entries), ...Object.keys(restored.entries)])]
        .map(itemKey => ({ kind: 'entry' as const, itemKey })),
      ...[...new Set([...Object.keys(current.styles), ...Object.keys(restored.styles)])]
        .map(itemKey => ({ kind: 'style' as const, itemKey })),
    ];
    const changedSlices = slices.filter(address => requireCanonicalJson(readAuthoringDraftSlice(current, address))
      !== requireCanonicalJson(readAuthoringDraftSlice(restored, address)));
    return {
      draft: restored, changedSlices, restoringPublishedSnapshot: true,
      identityDelta: {
        createdEntryIds: Object.keys(restored.entries).filter(id => !(id in current.entries)),
        deletedEntryIds: Object.keys(current.entries).filter(id => !(id in restored.entries)),
        createdAssetIds: Object.keys(restored.assets).filter(id => !(id in current.assets)),
        deletedAssetIds: Object.keys(current.assets).filter(id => !(id in restored.assets)),
      },
      result: undefined,
      async afterWrite({ transaction: writeTransaction }) {
        if (references.length === 0) return;
        await writeTransaction.delete(workshopDraftPrivateImageReferences).where(and(
          eq(workshopDraftPrivateImageReferences.draftId, draftId),
          eq(workshopDraftPrivateImageReferences.packageRecordId, packageRecordId),
        ));
        // Reference triggers retain objects shared with frozen owners. Existing GC releases private quota after deletion.
        for (const privateObjectId of objectIds) {
          const pending = await transitionDisposablePrivateImageToPendingDelete(writeTransaction, privateObjectId, new Date());
          if (!pending) continue;
          const scheduled = await scheduleAssetGcCleanup(writeTransaction, { ...pending, availableAt: pending.pendingDeleteAt, outboxId: uuidV7() });
          if (scheduled.created) cleanupOutboxIds.push(scheduled.outboxId);
        }
      },
    };
  });
  const mutation = unwrapWorkshopAuthoringPersistenceResult(result);
  return {
    response: { ...mutation.savedDraft, packageRecordId, releaseId: expectedReleaseId },
    cleanupOutboxIds,
  };
}
