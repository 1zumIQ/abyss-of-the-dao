import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS,
  projectReviewDiffDataTransport,
  reviewDiffDataTransportSchemaV1,
  reviewDiffDataTransportSchemaV2,
  type ReviewDiffDataV1,
} from '@daoyuan/domain/content-diff';

import {
  WorkshopAuthoringCommandSchemaVersion,
  workshopDraftIdSchema,
} from '@daoyuan/editor/domain/contracts';

/** Authoring and Review share the same bounded browser projection. */
export const WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS =
  WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS;

const workshopAuthoringDraftDiffTransportSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  diff: reviewDiffDataTransportSchemaV1,
});

/** V2 carries the entry-content tagged bounded diff; V1 responses stay readable. */
export const workshopAuthoringDraftDiffTransportSchemaV2 = workshopAuthoringDraftDiffTransportSchemaV1.extend({
  diff: reviewDiffDataTransportSchemaV2,
});

export const workshopAuthoringDraftDiffTransportResponseSchemaV2 = createEnvelopeSchema(
  2,
  workshopAuthoringDraftDiffTransportSchemaV2,
);

export const workshopAuthoringDraftDiffTransportCodec = createVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: workshopAuthoringDraftDiffTransportSchemaV2,
  persistedSchema: z.union([
    createEnvelopeSchema(
      WorkshopAuthoringCommandSchemaVersion,
      workshopAuthoringDraftDiffTransportSchemaV1,
    ),
    workshopAuthoringDraftDiffTransportResponseSchemaV2,
  ]),
  // A shipped V1 diff implies entry-content 1.
  migrate: (response) => (response.schemaVersion === 2
    ? response.data
    : { ...response.data, diff: { ...response.data.diff, contentVersion: 1 as const } }),
});

/** The bounded diff projector validates the full diff; the transport schema bounds the result. */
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
