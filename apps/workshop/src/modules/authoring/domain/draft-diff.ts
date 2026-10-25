import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import type { ReviewDiffDataV1 } from '@daoyuan/domain/content-diff';
import {
  WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS,
  projectReviewDiffDataTransport,
  reviewDiffDataTransportSchemaV1,
} from '@/modules/review/domain';

import {
  WorkshopAuthoringCommandSchemaVersion,
  workshopDraftIdSchema,
} from '@daoyuan/editor/domain/contracts';

/** Authoring and Review share the same bounded browser projection. */
export const WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS =
  WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS;

export const workshopAuthoringDraftDiffTransportSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  diff: reviewDiffDataTransportSchemaV1,
});

export const workshopAuthoringDraftDiffTransportResponseSchemaV1 =
  createEnvelopeSchema(
    WorkshopAuthoringCommandSchemaVersion,
    workshopAuthoringDraftDiffTransportSchemaV1,
  );

/** The bounded diff projector validates the full diff; the transport schema bounds the result. */
export function projectWorkshopAuthoringDraftDiffTransport(
  model: WorkshopAuthoringDraftDiffReadModelV1,
): WorkshopAuthoringDraftDiffTransportV1 {
  return workshopAuthoringDraftDiffTransportSchemaV1.parse({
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
export type WorkshopAuthoringDraftDiffTransportV1 = z.infer<
  typeof workshopAuthoringDraftDiffTransportSchemaV1
>;
