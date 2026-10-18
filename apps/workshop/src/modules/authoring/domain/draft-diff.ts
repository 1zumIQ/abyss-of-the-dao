import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS,
  projectReviewDiffDataTransport,
  reviewDiffDataSchemaV1,
  reviewDiffDataTransportSchemaV1,
  type ReviewDiffDataTransportV1,
} from '@/modules/review/domain';

import {
  WorkshopAuthoringCommandSchemaVersion,
  workshopDraftIdSchema,
} from './contracts';

/**
 * Kept as an authoring-facing alias for the established public contract.
 * Review and authoring now share one bounded diff projection.
 */
export const WORKSHOP_AUTHORING_DIFF_VISIBLE_LIMITS =
  WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS;

/** The revision pins the diff to the same CAS identity shown by the editor. */
export const workshopAuthoringDraftDiffReadModelSchemaV1 = z.strictObject({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  baseReleaseId: z.uuidv7().nullable(),
  diff: reviewDiffDataSchemaV1,
});

export const workshopAuthoringDiffDataTransportSchemaV1 =
  reviewDiffDataTransportSchemaV1;

export const workshopAuthoringDraftDiffTransportSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  revision: z.number().int().nonnegative().safe(),
  diff: workshopAuthoringDiffDataTransportSchemaV1,
});

export const workshopAuthoringDraftDiffTransportResponseSchemaV1 =
  createEnvelopeSchema(
    WorkshopAuthoringCommandSchemaVersion,
    workshopAuthoringDraftDiffTransportSchemaV1,
  );

export function projectWorkshopAuthoringDraftDiffTransport(
  raw: WorkshopAuthoringDraftDiffReadModelV1,
): WorkshopAuthoringDraftDiffTransportV1 {
  const model = workshopAuthoringDraftDiffReadModelSchemaV1.parse(raw);
  return workshopAuthoringDraftDiffTransportSchemaV1.parse({
    draftId: model.draftId,
    revision: model.revision,
    diff: projectReviewDiffDataTransport(model.diff),
  });
}

export type WorkshopAuthoringDraftDiffReadModelV1 = z.infer<
  typeof workshopAuthoringDraftDiffReadModelSchemaV1
>;
export type WorkshopAuthoringDiffDataTransportV1 =
  ReviewDiffDataTransportV1;
export type WorkshopAuthoringDraftDiffTransportV1 = z.infer<
  typeof workshopAuthoringDraftDiffTransportSchemaV1
>;
