import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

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
});

export const workshopAuthoringDraftDiffTransportCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: workshopAuthoringDraftDiffTransportSchemaV2,
});
export const workshopAuthoringDraftDiffTransportResponseSchemaV2 = workshopAuthoringDraftDiffTransportCodec.currentSchema;

/** The diff engine validated the full diff; the transport schema bounds the result. */
export function projectWorkshopAuthoringDraftDiffTransport(
  model: WorkshopAuthoringDraftDiffReadModelV1,
): WorkshopAuthoringDraftDiffTransport {
  return workshopAuthoringDraftDiffTransportSchemaV2.parse({
    draftId: model.draftId,
    revision: model.revision,
    diff: projectReviewDiffDataTransport(model.diff),
  });
}

/** The revision pins the diff to the same CAS identity shown by the editor. */
export type WorkshopAuthoringDraftDiffReadModelV1 = {
  draftId: string;
  revision: number;
  baseReleaseId: string | null;
  diff: ReviewDiffDataV1;
};
export type WorkshopAuthoringDraftDiffTransport = z.infer<
  typeof workshopAuthoringDraftDiffTransportSchemaV2
>;
