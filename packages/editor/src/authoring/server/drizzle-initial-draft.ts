import 'server-only';

import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopAuthoringDrafts,
  workshopPackageCreationIntents,
  workshopPackageVersionWorkflows,
  workshopUnpublishedQuotaAllocations,
} from '@daoyuan/database/workshop/schema';
import type { EncodedAuthoringDraft } from '@daoyuan/editor/drafts/draft-storage';
import { unpublishedContentCharge } from '@daoyuan/workshop-governance/identity/domain';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/** The row of a new Draft: revision 0, whose base is its own content. */
export function initialDraftRow({ draftId, workItemId, profileId, encodedDraft }: Readonly<{
  draftId: string;
  workItemId: string;
  profileId: string;
  encodedDraft: EncodedAuthoringDraft;
}>) {
  return {
    draftId,
    workItemId,
    revision: 0,
    contentEnvelope: encodedDraft.envelope,
    contentHash: encodedDraft.contentHash,
    payloadBytes: encodedDraft.payloadBytes,
    baseContentHash: encodedDraft.contentHash,
    basePayloadBytes: encodedDraft.payloadBytes,
    createdByProfileId: profileId,
    updatedByProfileId: profileId,
  } satisfies typeof workshopAuthoringDrafts.$inferInsert;
}

/**
 * Inserts the workflow, Draft, creation intent and quota allocation of a
 * creation command. The caller holds the package and usage locks and has
 * checked the quota.
 */
export const insertCreatedDraft = Effect.fn('editor.insert-created-draft')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    target: Readonly<{ packageRecordId: string; packageType: WorkshopPackageType; ownerProfileId: string | null }>;
    baseReleaseId: string | null;
    profileId: string;
    clientRequestId: string;
    creationCommandHash: string;
    workItemId: string;
    draftId: string;
    encodedDraft: EncodedAuthoringDraft;
  }>,
): Effect.fn.Return<void, unknown> {
  const { target, workItemId, profileId, encodedDraft } = record;
  const { packageRecordId } = target;
  yield* awaitPort(transaction.insert(workshopPackageVersionWorkflows).values({
    workItemId,
    packageRecordId,
    baseReleaseId: record.baseReleaseId,
    status: 'draft',
    createdByProfileId: profileId,
  }));
  yield* awaitPort(transaction.insert(workshopAuthoringDrafts).values(initialDraftRow(record)));
  yield* awaitPort(transaction.insert(workshopPackageCreationIntents).values({
    createdByProfileId: profileId,
    clientRequestId: record.clientRequestId,
    commandHash: record.creationCommandHash,
    packageRecordId,
    workItemId,
  }));
  yield* awaitPort(transaction.insert(workshopUnpublishedQuotaAllocations).values({
    packageRecordId,
    workItemId,
    ...unpublishedContentCharge(target, encodedDraft.payloadBytes),
  }));
});
