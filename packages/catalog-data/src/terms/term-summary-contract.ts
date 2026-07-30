import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import { z } from 'zod';

export const LEGACY_TERM_SUMMARY_SCHEMA_VERSION = 1 as const;
export const TERM_SUMMARY_SCHEMA_VERSION = 2 as const;
export const TERM_SUMMARY_GENERATED_BY_BASELINE = 'no-llm-baseline';
export const TERM_SUMMARY_GENERATED_BY_LLM = 'llm';
export const TERM_SUMMARY_GENERATED_BY_MANUAL = 'manual';

export const TERM_SUMMARY_QUALITY_ISSUES = [
  'empty_summary',
  'over_max_chars',
  'contains_newline',
  'contains_markdown_or_html',
  'contains_template_syntax',
  'contains_system_prompt_text',
  'possibly_sensitive_or_spoiler',
  'looks_like_title_expansion',
  'vague_wiki_summary',
  'repeats_title_without_value',
] as const;

const trimmedNonEmptyStringSchema = z.string()
  .transform((value) => value.trim())
  .pipe(z.string().min(1));
const canonicalTimestampSchema = z.string()
  .refine((value) => Number.isFinite(Date.parse(value)), 'Expected a valid timestamp')
  .transform((value) => new Date(value).toISOString());
const versionKeySchema = z.enum(REGISTERED_VERSION_KEYS);

export const termSummaryGeneratedBySchema = z.enum([
  TERM_SUMMARY_GENERATED_BY_BASELINE,
  TERM_SUMMARY_GENERATED_BY_LLM,
  TERM_SUMMARY_GENERATED_BY_MANUAL,
]);
export const termSummaryQualityIssueSchema = z.enum(TERM_SUMMARY_QUALITY_ISSUES);
export const termSummaryRecordSchema = z.object({
  kind: z.enum(['character', 'lore']),
  title: trimmedNonEmptyStringSchema,
  summary: z.string().transform((value) => value.trim()),
  sourceHash: z.string()
    .transform((value) => value.trim())
    .pipe(z.string().regex(/^sha256:[0-9a-f]{64}$/)),
  promptVersion: z.number().int().nonnegative(),
  model: z.string().transform((value) => value.trim()).nullable().default(null),
  generatedBy: termSummaryGeneratedBySchema,
  locked: z.boolean().optional(),
  copiedFrom: versionKeySchema.optional(),
  updatedAt: canonicalTimestampSchema,
  qualityIssues: z.array(termSummaryQualityIssueSchema)
    .transform((issues) => Array.from(new Set(issues)))
    .default([]),
});

const termSummaryRecordsSchema = z.record(z.string(), termSummaryRecordSchema)
  .superRefine(validateTermSummaryRecordKeys);
const termSummaryDataFields = {
  version: versionKeySchema,
  promptVersion: z.number().int().nonnegative(),
  maxSummaryChars: z.number().int().positive(),
  generatedAt: canonicalTimestampSchema,
  records: termSummaryRecordsSchema,
} as const;

export const termSummaryDataSchema = z.object(termSummaryDataFields);
const legacyTermSummaryFileSchema = z.object({
  schemaVersion: z.literal(LEGACY_TERM_SUMMARY_SCHEMA_VERSION),
  ...termSummaryDataFields,
});
const currentTermSummaryFileSchema = createEnvelopeSchema(
  TERM_SUMMARY_SCHEMA_VERSION,
  termSummaryDataSchema,
);
const persistedTermSummaryFileSchema = z.discriminatedUnion('schemaVersion', [
  legacyTermSummaryFileSchema,
  currentTermSummaryFileSchema,
]);

export type TermSummaryGeneratedBy = z.infer<typeof termSummaryGeneratedBySchema>;
export type TermSummaryQualityIssue = z.infer<typeof termSummaryQualityIssueSchema>;
export type TermSummaryRecord = z.infer<typeof termSummaryRecordSchema>;
/** Normalized in-memory term summary data; persistence always uses TermSummaryEnvelope. */
export type TermSummaryFile = z.infer<typeof termSummaryDataSchema>;
export type LegacyTermSummaryFile = z.infer<typeof legacyTermSummaryFileSchema>;
export type TermSummaryEnvelope = SchemaEnvelope<
  typeof TERM_SUMMARY_SCHEMA_VERSION,
  TermSummaryFile
>;
type PersistedTermSummaryFile = z.infer<typeof persistedTermSummaryFileSchema>;

export const termSummaryFileCodec = createVersionedEnvelopeCodec<
  typeof TERM_SUMMARY_SCHEMA_VERSION,
  TermSummaryFile,
  PersistedTermSummaryFile
>({
  schemaVersion: TERM_SUMMARY_SCHEMA_VERSION,
  dataSchema: termSummaryDataSchema,
  persistedSchema: persistedTermSummaryFileSchema,
  migrate: (persisted) => persisted.schemaVersion === LEGACY_TERM_SUMMARY_SCHEMA_VERSION
    ? {
        version: persisted.version,
        promptVersion: persisted.promptVersion,
        maxSummaryChars: persisted.maxSummaryChars,
        generatedAt: persisted.generatedAt,
        records: persisted.records,
      }
    : persisted.data,
});

function validateTermSummaryRecordKeys(
  records: Record<string, { kind: 'character' | 'lore'; title: string }>,
  context: z.RefinementCtx,
): void {
  for (const [recordId, record] of Object.entries(records)) {
    const valid = record.kind === 'character'
      ? recordId === `character:${record.title}`
      : /^lore:[^:]+:\d+$/.test(recordId);
    if (!valid) {
      context.addIssue({
        code: 'custom',
        path: [recordId],
        message: `Term summary record id does not match ${record.kind} record`,
      });
    }
  }
}
