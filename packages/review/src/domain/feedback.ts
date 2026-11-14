import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { sha256Schema } from '@daoyuan/domain/mod-content/primitives';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import {
  validationFindingSchemaV1,
  validationLocatorSchemaV1,
} from '@daoyuan/rules/findings';
import { z } from 'zod';

const ValidationReportSchemaVersion = 1 as const;

export const reviewFeedbackSchemaV1 = z.strictObject({
  source: z.literal('review'),
  feedbackId: z.uuidv7(),
  code: z.string().regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/),
  message: workshopNormalizedLabelSchema,
  locator: validationLocatorSchemaV1,
  relatedLocators: z.array(validationLocatorSchemaV1),
});

const validationRunFailureSchemaV1 = z.strictObject({
  code: z.string().regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/),
  message: workshopNormalizedLabelSchema,
  retryable: z.boolean(),
});

const validationReportBaseShape = {
  runId: z.uuidv7(),
  draftId: z.uuidv7(),
  revision: z.number().int().nonnegative(),
  snapshotHash: sha256Schema,
  rulesetVersion: workshopNormalizedLabelSchema,
} as const;

const validationReportDataSchemaV1 = z.discriminatedUnion('status', [
  z.object({
    ...validationReportBaseShape,
    status: z.literal('completed'),
    findings: z.array(validationFindingSchemaV1),
  }),
  z.object({
    ...validationReportBaseShape,
    status: z.literal('failed'),
    failure: validationRunFailureSchemaV1,
  }),
]);

export const validationReportCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ValidationReportSchemaVersion,
  dataSchema: validationReportDataSchemaV1,
});

export type ReviewFeedbackV1 = z.infer<typeof reviewFeedbackSchemaV1>;
