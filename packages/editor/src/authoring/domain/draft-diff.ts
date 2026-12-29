import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { workshopContentNameSchema } from '@daoyuan/domain/dymod/content-text';

import {
  projectReviewDiffDataTransport,
  reviewDiffDataTransportSchemaV2,
  type ReviewDiffDataV1,
} from '@daoyuan/domain/content-diff';

import {
  workshopDraftIdSchema,
} from '@daoyuan/editor/domain/contracts';

/** Current response carries the entry-content tagged bounded diff. */
export const workshopAuthoringDraftDiffTransportSchemaV2 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  diff: reviewDiffDataTransportSchemaV2,
  // The operator CLI also reads v2. A server without labels still supplies all diff facts.
  entryLabels: z.record(entryIdSchema, workshopContentNameSchema).default({}),
}).refine(({ diff, entryLabels }) => {
  const visible = new Set(diff.entryChanges.map(change => change.entryId));
  return Object.keys(entryLabels).every(id => visible.has(id));
});

export const workshopAuthoringDraftDiffTransportCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: workshopAuthoringDraftDiffTransportSchemaV2,
});
export const workshopAuthoringDraftDiffTransportResponseSchemaV2 = workshopAuthoringDraftDiffTransportCodec.currentSchema;

/** Encoding the response through the transport codec validates and bounds the result. */
export function projectWorkshopAuthoringDraftDiffTransport(
  model: WorkshopAuthoringDraftDiffReadModelV1,
): WorkshopAuthoringDraftDiffTransport {
  const diff = projectReviewDiffDataTransport(model.diff);
  const entryLabels: WorkshopAuthoringDraftDiffTransport['entryLabels'] = {};
  for (const { entryId } of diff.entryChanges) {
    const label = model.entryLabel(entryId);
    if (label !== undefined) entryLabels[entryId] = label;
  }
  return { draftId: model.draftId, revision: model.revision, diff, entryLabels };
}

/** The revision pins the diff to the same CAS identity shown by the editor. */
export type WorkshopAuthoringDraftDiffReadModelV1 = Pick<WorkshopAuthoringDraftDiffTransport, 'draftId' | 'revision'> & {
  baseReleaseId: string | null;
  diff: ReviewDiffDataV1;
  /** Read a visible change's name from the same revision. Removed entries have no current name. */
  entryLabel(entryId: string): string | undefined;
};
export type WorkshopAuthoringDraftDiffTransport = z.infer<
  typeof workshopAuthoringDraftDiffTransportSchemaV2
>;
