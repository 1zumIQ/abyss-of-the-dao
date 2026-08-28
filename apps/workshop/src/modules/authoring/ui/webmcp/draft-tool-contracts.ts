import { z } from 'zod';

import { draftEntrySchemaV1 } from '@/modules/content/domain/draft';
import {
  labelSchema,
  normalizedTextSchema,
  packageSummaryInputSchema,
  packageTitleInputSchema,
} from '@/modules/content/domain/primitives';

const basicValueSchema = z.strictObject({
  version: normalizedTextSchema,
  displayName: packageTitleInputSchema,
  summary: packageSummaryInputSchema,
});

const relationsValueSchema = z.strictObject({
  dependencies: z.record(labelSchema, normalizedTextSchema),
  conflicts: z.record(labelSchema, normalizedTextSchema),
});

export const workshopDraftWebMcpValueSchemas = {
  basic: basicValueSchema,
  relations: relationsValueSchema,
  readme: normalizedTextSchema,
  entry: draftEntrySchemaV1,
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
