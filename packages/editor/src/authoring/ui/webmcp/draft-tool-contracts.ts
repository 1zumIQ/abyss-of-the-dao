import { z } from 'zod';

import { workshopAuthoringBasicValueSchemaV1 } from '@daoyuan/editor/domain/basic-value';
import {
  draftEntrySchemaV1,
  draftScriptEntrySchemaV1,
} from '@daoyuan/domain/mod-content/draft';
import {
  labelSchema,
  normalizedTextSchema,
} from '@daoyuan/domain/mod-content/primitives';

const relationsValueSchema = z.strictObject({
  dependencies: z.record(labelSchema, normalizedTextSchema),
  conflicts: z.record(labelSchema, normalizedTextSchema),
});

/**
 * WebMCP advertises each value as JSON Schema. Script `data` is described as a
 * JSON object here; the Draft entry schema enforces its full rules on save.
 */
const webMcpDraftEntrySchema = z.discriminatedUnion('type', [
  ...draftEntrySchemaV1.options,
  z.strictObject({
    type: z.literal('script'),
    content: draftScriptEntrySchemaV1.extend({
      data: z.record(z.string(), z.json()),
    }),
  }),
]);

export const workshopDraftWebMcpValueSchemas = {
  basic: workshopAuthoringBasicValueSchemaV1,
  relations: relationsValueSchema,
  readme: normalizedTextSchema,
  entry: webMcpDraftEntrySchema,
  style: normalizedTextSchema,
} as const;

export type CurrentDraftSectionTarget =
  | Readonly<{ kind: 'basic'; label: string }>
  | Readonly<{ kind: 'relations'; label: string }>
  | Readonly<{ kind: 'readme'; label: string }>
  | Readonly<{ kind: 'entry'; label: string; identity: string }>
  | Readonly<{ kind: 'style'; label: string; identity: string }>;

export type CurrentDraftSectionBinding<Value = unknown> = Readonly<{
  token: string;
  sectionId: string;
  target: CurrentDraftSectionTarget;
  valueSchema: z.ZodType<Value>;
  editable: boolean;
  isCurrent: () => boolean;
  onTargetRemoved?: () => void;
}>;
