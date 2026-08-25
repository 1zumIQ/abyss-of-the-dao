import 'server-only';

import type { AuthoringDraftDataV1 } from '@/modules/content/domain';
import {
  materializeAuthoringDraftFromStorage,
  planAuthoringDraftSliceWrites,
  type MaterializedAuthoringDraft,
  type MaterializedAuthoringDraftStorage,
} from './draft-slice-storage';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server';
import { workshopAuthoringDraftSlices } from '@/platform/database/schema';
import {
  eq,
  inArray,
  sql,
} from 'drizzle-orm';

export async function readMaterializedAuthoringDraft(
  transaction: WorkshopDatabaseTransaction,
  row: MaterializedAuthoringDraftStorage,
): Promise<MaterializedAuthoringDraft> {
  const slices = await transaction.select({
    draftRevision: workshopAuthoringDraftSlices.draftRevision,
    kind: workshopAuthoringDraftSlices.kind,
    itemKey: workshopAuthoringDraftSlices.itemKey,
    valueEnvelope: workshopAuthoringDraftSlices.valueEnvelope,
    valueHash: workshopAuthoringDraftSlices.valueHash,
    valueBytes: workshopAuthoringDraftSlices.valueBytes,
  }).from(workshopAuthoringDraftSlices).where(eq(
    workshopAuthoringDraftSlices.draftId,
    row.draftId,
  ));
  return materializeAuthoringDraftFromStorage(row, slices);
}

export async function readMaterializedAuthoringDrafts(
  transaction: WorkshopDatabaseTransaction,
  rows: readonly MaterializedAuthoringDraftStorage[],
): Promise<ReadonlyMap<string, MaterializedAuthoringDraft>> {
  if (rows.length === 0) return new Map();
  const slices = await transaction.select({
    draftId: workshopAuthoringDraftSlices.draftId,
    draftRevision: workshopAuthoringDraftSlices.draftRevision,
    kind: workshopAuthoringDraftSlices.kind,
    itemKey: workshopAuthoringDraftSlices.itemKey,
    valueEnvelope: workshopAuthoringDraftSlices.valueEnvelope,
    valueHash: workshopAuthoringDraftSlices.valueHash,
    valueBytes: workshopAuthoringDraftSlices.valueBytes,
  }).from(workshopAuthoringDraftSlices).where(inArray(
    workshopAuthoringDraftSlices.draftId,
    rows.map(({ draftId }) => draftId),
  ));
  const slicesByDraft = new Map<string, typeof slices>();
  for (const slice of slices) {
    const grouped = slicesByDraft.get(slice.draftId) ?? [];
    grouped.push(slice);
    slicesByDraft.set(slice.draftId, grouped);
  }
  return new Map(rows.map((row) => [
    row.draftId,
    materializeAuthoringDraftFromStorage(
      row,
      slicesByDraft.get(row.draftId) ?? [],
    ),
  ]));
}

export async function persistAuthoringDraftSlices(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    draftId: string;
    draftRevision: number;
    base: AuthoringDraftDataV1;
    current: AuthoringDraftDataV1;
    proposed: AuthoringDraftDataV1;
    updatedAt: Date;
    onPlanned?: (durationMs: number) => void;
  }>,
): Promise<void> {
  const planningStartedAt = input.onPlanned ? performance.now() : 0;
  const writes = planAuthoringDraftSliceWrites(
    input.base,
    input.current,
    input.proposed,
  );
  input.onPlanned?.(performance.now() - planningStartedAt);
  const upserts = writes.map(({ address, encoded }) => ({
    draftId: input.draftId,
    draftRevision: input.draftRevision,
    kind: address.kind,
    itemKey: address.itemKey,
    valueEnvelope: encoded.envelope,
    valueHash: encoded.contentHash,
    valueBytes: encoded.payloadBytes,
    updatedAt: input.updatedAt,
  }));
  if (upserts.length === 0) return;
  await transaction.insert(workshopAuthoringDraftSlices).values(upserts)
    .onConflictDoUpdate({
      target: [
        workshopAuthoringDraftSlices.draftId,
        workshopAuthoringDraftSlices.kind,
        workshopAuthoringDraftSlices.itemKey,
      ],
      set: {
        valueEnvelope: sql`excluded.value_envelope`,
        valueHash: sql`excluded.value_hash`,
        valueBytes: sql`excluded.value_bytes`,
        draftRevision: sql`excluded.draft_revision`,
        updatedAt: sql`excluded.updated_at`,
      },
    });
}
