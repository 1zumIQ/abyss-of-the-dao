import * as z from 'zod';

import {
  authoringDraftBasicSliceValueSchemaV1,
  authoringDraftRelationsSliceValueSchemaV1,
} from '@daoyuan/domain/mod-content/draft';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryContentSchemaAt,
  workshopEntryKindsAt,
  workshopDraftReplacementEntrySchema,
} from '@daoyuan/domain/entry-content';
import {
  draftEntryResourceReferenceMembers,
  isWorkshopEntryResourceKind,
} from '@daoyuan/domain/entry-content/resource';
import { normalizedTextSchema } from '@daoyuan/schema/text';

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

/** A Regex/script entry as its metadata and resource identity, never its content. */
const webMcpDraftEntryResourceSchema = z.discriminatedUnion('type', [
  draftEntryResourceReferenceMembers.regex,
  draftEntryResourceReferenceMembers.script,
]);

export const workshopDraftWebMcpValueSchemas = {
  basic: authoringDraftBasicSliceValueSchemaV1,
  relations: authoringDraftRelationsSliceValueSchemaV1,
  readme: normalizedTextSchema,
  entry: webMcpDraftEntrySchema,
  entryResource: webMcpDraftEntryResourceSchema,
  entryReplacement: z.object({ entry: workshopDraftReplacementEntrySchema }).transform(({ entry }) => entry),
  style: normalizedTextSchema,
} as const;

type ValueOf<Section extends keyof typeof workshopDraftWebMcpValueSchemas> =
  z.output<(typeof workshopDraftWebMcpValueSchemas)[Section]>;

/** The live value of each kind of section. */
export type WorkshopDraftWebMcpValues = Readonly<{
  basic: ValueOf<'basic'>;
  relations: ValueOf<'relations'>;
  readme: ValueOf<'readme'>;
  entry: ValueOf<'entry' | 'entryResource' | 'entryReplacement'>;
  style: ValueOf<'style'>;
}>;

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
