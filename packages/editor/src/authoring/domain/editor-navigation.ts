import { JSON_POINTER_PATTERN } from '@daoyuan/schema/json-pointer';
import { z } from 'zod';

import { assetIdSchema, entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';

const singleSearchValueSchema = z.string().max(1_024);
const jsonPointerSchema = singleSearchValueSchema.regex(JSON_POINTER_PATTERN);
const positiveIntegerSearchValueSchema = z.string()
  .regex(/^[1-9]\d*$/u)
  .transform(Number)
  .pipe(z.number().int().positive().safe());

const editorNavigationSearchParamsSchema = z.strictObject({
  entry: entryIdSchema.optional(),
  asset: assetIdSchema.optional(),
  style: draftStylePathSchemaV1.optional(),
  relation: z.enum(['dependency', 'conflict']).optional(),
  target: workshopNormalizedLabelSchema.optional(),
  focus: jsonPointerSchema.optional(),
  line: positiveIntegerSearchValueSchema.optional(),
  column: positiveIntegerSearchValueSchema.optional(),
}).superRefine((data, context) => {
  const { column, line } = data;
  if ((line === undefined) !== (column === undefined)) {
    context.addIssue({
      code: 'custom',
      path: [line === undefined ? 'line' : 'column'],
      message: 'Text navigation requires both line and column',
    });
  }
  if ((data.relation === undefined) !== (data.target === undefined)) {
    context.addIssue({
      code: 'custom',
      path: [data.relation === undefined ? 'relation' : 'target'],
      message: 'Relation navigation requires both relation and target',
    });
  }
});

export type EditorTextPosition = Readonly<{ line: number; column: number }>;

export type EditorNavigationState = Readonly<{
  entryId: string | null;
  assetId: string | null;
  stylePath: string | null;
  relation: 'dependency' | 'conflict' | null;
  relationTargetId: string | null;
  focusPointer: string | null;
  textPosition: EditorTextPosition | null;
}>;

export const emptyEditorNavigationState: EditorNavigationState = Object.freeze({
  entryId: null,
  assetId: null,
  stylePath: null,
  relation: null,
  relationTargetId: null,
  focusPointer: null,
  textPosition: null,
});

export function decodeEditorNavigationSearchParams(input: unknown): EditorNavigationState {
  const parsed = editorNavigationSearchParamsSchema.safeParse(input);
  if (!parsed.success) return emptyEditorNavigationState;
  return {
    entryId: parsed.data.entry ?? null,
    assetId: parsed.data.asset ?? null,
    stylePath: parsed.data.style ?? null,
    relation: parsed.data.relation ?? null,
    relationTargetId: parsed.data.target ?? null,
    focusPointer: parsed.data.focus ?? null,
    textPosition: parsed.data.line === undefined || parsed.data.column === undefined
      ? null
      : { line: parsed.data.line, column: parsed.data.column },
  };
}
