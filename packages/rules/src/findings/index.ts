import { JSON_POINTER_PATTERN } from '@daoyuan/schema/json-pointer';
import { assetIdSchema, entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import { z } from 'zod';

const packageValidationTargetSchema = z.strictObject({ kind: z.literal('package') });
const relationValidationTargetSchema = z.strictObject({
  kind: z.literal('relation'),
  relation: z.enum(['dependency', 'conflict']),
  targetId: workshopNormalizedLabelSchema,
});
const entryValidationTargetSchema = z.strictObject({
  kind: z.literal('entry'),
  entryId: entryIdSchema,
});
const assetValidationTargetSchema = z.strictObject({
  kind: z.literal('asset'),
  assetId: assetIdSchema,
});
const fileValidationTargetSchema = z.strictObject({
  kind: z.literal('file'),
  path: workshopNormalizedLabelSchema,
});

const textRangeSchema = z.strictObject({
  start: z.strictObject({
    line: z.number().int().positive(),
    column: z.number().int().positive(),
  }),
  end: z.strictObject({
    line: z.number().int().positive(),
    column: z.number().int().positive(),
  }),
}).refine(
  ({ start, end }) => end.line > start.line
    || (end.line === start.line && end.column >= start.column),
  { path: ['end'], message: 'Text range end must not precede start' },
);

const jsonPointerSchema = z.string().regex(JSON_POINTER_PATTERN);

export const validationLocatorSchemaV1 = z.discriminatedUnion('area', [
  z.strictObject({
    area: z.literal('package'),
    target: packageValidationTargetSchema,
    pointer: jsonPointerSchema.optional(),
  }),
  z.strictObject({
    area: z.literal('relations'),
    target: relationValidationTargetSchema,
    pointer: jsonPointerSchema.optional(),
  }),
  z.strictObject({
    area: z.literal('entries'),
    target: entryValidationTargetSchema,
    pointer: jsonPointerSchema.optional(),
    textRange: textRangeSchema.optional(),
  }),
  z.strictObject({
    area: z.literal('assets'),
    target: assetValidationTargetSchema,
    pointer: jsonPointerSchema.optional(),
  }),
  z.strictObject({
    area: z.literal('styles'),
    target: fileValidationTargetSchema.extend({
      path: z.string().regex(/^assets\/[a-z][a-z0-9_-]*\.css$/),
    }),
    textRange: textRangeSchema.optional(),
  }),
  z.strictObject({
    area: z.literal('readme'),
    target: fileValidationTargetSchema.extend({ path: z.literal('README.md') }),
    textRange: textRangeSchema.optional(),
  }),
  z.strictObject({
    area: z.literal('version'),
    target: packageValidationTargetSchema,
    pointer: jsonPointerSchema.optional(),
  }),
]);

export const validationFindingSchemaV1 = z.strictObject({
  source: z.literal('validation'),
  ruleId: workshopNormalizedLabelSchema,
  ruleVersion: workshopNormalizedLabelSchema,
  code: z.string().regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/),
  severity: z.enum(['error', 'warning', 'info']),
  message: workshopNormalizedLabelSchema,
  locator: validationLocatorSchemaV1,
  relatedLocators: z.array(validationLocatorSchemaV1),
});

export const validationRuleFindingSchemaV1 = z.strictObject({
  code: z.string().regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u),
  message: normalizedTextSchema.min(1).max(1_000),
  locator: validationLocatorSchemaV1,
  relatedLocators: z.array(validationLocatorSchemaV1).max(32).default([]),
});

export type ValidationLocatorV1 = z.infer<typeof validationLocatorSchemaV1>;
export type ValidationFindingV1 = z.infer<typeof validationFindingSchemaV1>;
export type ValidationRuleFindingV1 = z.infer<typeof validationRuleFindingSchemaV1>;
