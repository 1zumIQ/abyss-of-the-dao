import 'server-only';

import {
  materializeAuthoringDraftFromStorage,
  type AuthoringDraftSliceWrite,
  type MaterializedAuthoringDraft,
  type MaterializedAuthoringDraftStorage,
} from './draft-slice-storage';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopAuthoringDraftSlices } from '@daoyuan/database/workshop/schema';
import {
  eq,
  sql,
} from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

export function readMaterializedAuthoringDraft(
  transaction: WorkshopDatabaseTransaction,
  row: MaterializedAuthoringDraftStorage,
): Promise<MaterializedAuthoringDraft> {
  return runPromise(Effect.gen(function* () {
    const slices = yield* awaitPort(transaction.select({
      draftRevision: workshopAuthoringDraftSlices.draftRevision,
      kind: workshopAuthoringDraftSlices.kind,
      itemKey: workshopAuthoringDraftSlices.itemKey,
      valueEnvelope: workshopAuthoringDraftSlices.valueEnvelope,
      valueHash: workshopAuthoringDraftSlices.valueHash,
      valueBytes: workshopAuthoringDraftSlices.valueBytes,
    }).from(workshopAuthoringDraftSlices).where(eq(
      workshopAuthoringDraftSlices.draftId,
      row.draftId,
    )));
    return materializeAuthoringDraftFromStorage(row, slices);
  }));
}

export const persistAuthoringDraftSlices = Effect.fn('editor.persist-authoring-draft-slices')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    draftId: string;
    draftRevision: number;
    writes: readonly AuthoringDraftSliceWrite[];
    updatedAt: Date;
  }>,
): Effect.fn.Return<void, unknown> {
  const upserts = input.writes.map(({ address, encoded }) => ({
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
  yield* awaitPort(transaction.insert(workshopAuthoringDraftSlices).values(upserts)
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
    }));
});
