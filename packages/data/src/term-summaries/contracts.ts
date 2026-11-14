import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { wikiEntryKindSchema, type WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { z } from 'zod';

const LEGACY_TERM_SUMMARY_SCHEMA_VERSION = 1 as const;
export const TERM_SUMMARY_SCHEMA_VERSION = 2 as const;
export const TERM_SUMMARY_GENERATED_BY_BASELINE = 'no-llm-baseline';
export const TERM_SUMMARY_GENERATED_BY_LLM = 'llm';
export const TERM_SUMMARY_GENERATED_BY_MANUAL = 'manual';

const TERM_SUMMARY_QUALITY_ISSUES = [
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

const termSummaryGeneratedBySchema = z.enum([
  TERM_SUMMARY_GENERATED_BY_BASELINE,
  TERM_SUMMARY_GENERATED_BY_LLM,
  TERM_SUMMARY_GENERATED_BY_MANUAL,
]);
const termSummaryQualityIssueSchema = z.enum(TERM_SUMMARY_QUALITY_ISSUES);
const termSummaryRecordSchema = z.object({
  kind: wikiEntryKindSchema,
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

const termSummaryDataSchema = z.object(termSummaryDataFields);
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

export type TermSummaryQualityIssue = z.infer<typeof termSummaryQualityIssueSchema>;
export type TermSummaryRecord = z.infer<typeof termSummaryRecordSchema>;
/** Normalized in-memory term summary data; persistence always uses TermSummaryEnvelope. */
export type TermSummaryFile = z.infer<typeof termSummaryDataSchema>;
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

/**
 * The published summary of one record: null when the file has none, and an
 * error when its record is not a usable generated or manual summary.
 */
export function readValidatedTermSummary(
  file: TermSummaryFile,
  recordId: string,
  kind: WikiEntryKind,
  title: string,
): string | null {
  const record = file.records[recordId];
  if (!record) return null;
  if (
    record.kind !== kind
    || record.title !== title
    || (
      record.generatedBy !== TERM_SUMMARY_GENERATED_BY_LLM
      && record.generatedBy !== TERM_SUMMARY_GENERATED_BY_MANUAL
    )
    || record.qualityIssues.length > 0
    || !record.summary
  ) {
    throw new Error(`Invalid ${kind} summary for ${file.version} ${title}`);
  }
  return record.summary;
}

function validateTermSummaryRecordKeys(
  records: Record<string, { kind: WikiEntryKind; title: string }>,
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
