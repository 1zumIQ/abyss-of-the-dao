import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  assetIdSchema,
  entryIdSchema,
  labelSchema,
  sha256Schema,
} from './primitives';

export const ValidationReportSchemaVersion = 1 as const;

export const validationAreaSchema = z.enum([
  'package',
  'entries',
  'assets',
  'styles',
  'relations',
  'readme',
  'version',
]);

export const packageValidationTargetSchema = z.object({ kind: z.literal('package') });
export const relationValidationTargetSchema = z.object({
  kind: z.literal('relation'),
  relation: z.enum(['dependency', 'conflict']),
  targetId: labelSchema,
});
export const entryValidationTargetSchema = z.object({
  kind: z.literal('entry'),
  entryId: entryIdSchema,
});
export const assetValidationTargetSchema = z.object({
  kind: z.literal('asset'),
  assetId: assetIdSchema,
});
export const fileValidationTargetSchema = z.object({
  kind: z.literal('file'),
  path: labelSchema,
});

export const validationTargetSchema = z.discriminatedUnion('kind', [
  packageValidationTargetSchema,
  relationValidationTargetSchema,
  entryValidationTargetSchema,
  assetValidationTargetSchema,
  fileValidationTargetSchema,
]);

export const textRangeSchema = z.object({
  start: z.object({
    line: z.number().int().positive(),
    column: z.number().int().positive(),
  }),
  end: z.object({
    line: z.number().int().positive(),
    column: z.number().int().positive(),
  }),
}).refine(
  ({ start, end }) => end.line > start.line
    || (end.line === start.line && end.column >= start.column),
  { path: ['end'], message: 'Text range end must not precede start' },
);

const jsonPointerSchema = z.string().regex(/^(?:\/(?:[^~/]|~0|~1)*)*$/);

export const validationLocatorSchemaV1 = z.discriminatedUnion('area', [
  z.object({
    area: z.literal('package'),
    target: packageValidationTargetSchema,
    pointer: jsonPointerSchema.optional(),
  }),
  z.object({
    area: z.literal('relations'),
    target: relationValidationTargetSchema,
    pointer: jsonPointerSchema.optional(),
  }),
  z.object({
    area: z.literal('entries'),
    target: entryValidationTargetSchema,
    pointer: jsonPointerSchema.optional(),
    textRange: textRangeSchema.optional(),
  }),
  z.object({
    area: z.literal('assets'),
    target: assetValidationTargetSchema,
    pointer: jsonPointerSchema.optional(),
  }),
  z.object({
    area: z.literal('styles'),
    target: fileValidationTargetSchema.extend({
      path: z.string().regex(/^assets\/[a-z][a-z0-9_-]*\.css$/),
    }),
    textRange: textRangeSchema.optional(),
  }),
  z.object({
    area: z.literal('readme'),
    target: fileValidationTargetSchema.extend({ path: z.literal('README.md') }),
    textRange: textRangeSchema.optional(),
  }),
  z.object({
    area: z.literal('version'),
    target: packageValidationTargetSchema,
    pointer: jsonPointerSchema.optional(),
  }),
]);

export const validationFindingSchemaV1 = z.object({
  source: z.literal('validation'),
  ruleId: labelSchema,
  ruleVersion: labelSchema,
  code: z.string().regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/),
  severity: z.enum(['error', 'warning', 'info']),
  message: labelSchema,
  locator: validationLocatorSchemaV1,
  relatedLocators: z.array(validationLocatorSchemaV1),
});

export const reviewFeedbackSchemaV1 = z.object({
  source: z.literal('review'),
  feedbackId: z.uuidv7(),
  code: z.string().regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/),
  message: labelSchema,
  locator: validationLocatorSchemaV1,
  relatedLocators: z.array(validationLocatorSchemaV1),
});

export const validationRunFailureSchemaV1 = z.object({
  code: z.string().regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/),
  message: labelSchema,
  retryable: z.boolean(),
});

const validationReportBaseShape = {
  runId: z.uuidv7(),
  draftId: z.uuidv7(),
  revision: z.number().int().nonnegative(),
  snapshotHash: sha256Schema,
  rulesetVersion: labelSchema,
} as const;

export const validationReportDataSchemaV1 = z.discriminatedUnion('status', [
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

export const validationReportEnvelopeSchemaV1 = createEnvelopeSchema(
  ValidationReportSchemaVersion,
  validationReportDataSchemaV1,
);

export const validationReportCodec = createVersionedEnvelopeCodec({
  schemaVersion: ValidationReportSchemaVersion,
  dataSchema: validationReportDataSchemaV1,
  persistedSchema: validationReportEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type ValidationLocatorV1 = z.infer<typeof validationLocatorSchemaV1>;
export type ValidationFindingV1 = z.infer<typeof validationFindingSchemaV1>;
export type ReviewFeedbackV1 = z.infer<typeof reviewFeedbackSchemaV1>;
export type ValidationReportDataV1 = z.infer<typeof validationReportDataSchemaV1>;
