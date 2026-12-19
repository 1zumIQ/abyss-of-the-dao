import { z } from 'zod';

import { workshopAuthoringBasicValueSchemaV1 } from '@daoyuan/editor/domain/basic-value';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryContentSchemaAt,
  workshopEntryKindsAt,
  workshopReplacementEntrySchema,
} from '@daoyuan/domain/entry-content';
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

/**
 * Worldbook and Character additions of the current entry-content version, the
 * kinds and operation an agent edits field by field.
 */
const webMcpDraftEntityOptions = workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
  .filter((kind) => !isWorkshopEntryResourceKind(kind))
  .map((kind) => z.strictObject({
    type: z.literal(kind),
    operation: z.literal('add'),
    content: workshopEntryContentSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'draft', kind),
  }));
const webMcpDraftEntrySchema = z.discriminatedUnion(
  'type',
  webMcpDraftEntityOptions as [typeof webMcpDraftEntityOptions[number], ...typeof webMcpDraftEntityOptions],
);

/** A replacement as stored: its target and patch. Agents change it with manage_entries. */
const webMcpDraftEntryReplacementOptions = workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
  .map((kind) => workshopReplacementEntrySchema(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, kind, 'draft'));
const webMcpDraftEntryReplacementSchema = z.union(
  webMcpDraftEntryReplacementOptions as [
    typeof webMcpDraftEntryReplacementOptions[number],
    ...typeof webMcpDraftEntryReplacementOptions,
  ],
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
  entryReplacement: z.object({ entry: webMcpDraftEntryReplacementSchema }).transform(({ entry }) => entry),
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
