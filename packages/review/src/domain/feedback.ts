import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import {
  validationFindingSchemaV1,
  validationLocatorSchemaV1,
} from '@daoyuan/rules/findings';
import * as z from 'zod';

export const reviewFeedbackSchemaV1 = z.strictObject({
  source: z.literal('review'),
  feedbackId: z.uuidv7(),
  code: validationFindingSchemaV1.shape.code,
  message: workshopNormalizedLabelSchema,
  locator: validationLocatorSchemaV1,
  relatedLocators: z.array(validationLocatorSchemaV1),
});

export type ReviewFeedbackV1 = z.infer<typeof reviewFeedbackSchemaV1>;
