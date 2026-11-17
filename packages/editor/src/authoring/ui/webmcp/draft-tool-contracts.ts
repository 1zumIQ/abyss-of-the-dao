import { z } from 'zod';

import { workshopAuthoringBasicValueSchemaV1 } from '@daoyuan/editor/domain/basic-value';
import { draftEntrySchemaV1 } from '@daoyuan/domain/mod-content/draft';
import {
  draftEntryResourceReferenceMembers,
  isWorkshopEntryResourceKind,
} from '@daoyuan/domain/entry-content/resource';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { normalizedTextSchema } from '@daoyuan/schema/text';

const relationsValueSchema = z.strictObject({
  dependencies: z.record(workshopNormalizedLabelSchema, normalizedTextSchema),
  conflicts: z.record(workshopNormalizedLabelSchema, normalizedTextSchema),
});

/** Worldbook and Character entries, the kinds an agent edits field by field. */
const webMcpDraftEntityOptions = draftEntrySchemaV1.options.filter(
  (option) => !isWorkshopEntryResourceKind(option.shape.type.value),
);
const webMcpDraftEntrySchema = z.discriminatedUnion(
  'type',
  webMcpDraftEntityOptions as [typeof webMcpDraftEntityOptions[number], ...typeof webMcpDraftEntityOptions],
);

/** A Regex/script entry as its metadata and resource identity, never its content. */
const webMcpDraftEntryResourceSchema = z.discriminatedUnion('type', [
  draftEntryResourceReferenceMembers.regex,
  draftEntryResourceReferenceMembers.script,
]);

export const workshopDraftWebMcpValueSchemas = {
  basic: workshopAuthoringBasicValueSchemaV1,
  relations: relationsValueSchema,
  readme: normalizedTextSchema,
  entry: webMcpDraftEntrySchema,
  entryResource: webMcpDraftEntryResourceSchema,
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
