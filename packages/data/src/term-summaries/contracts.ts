import {
  createSingleVersionEnvelopeCodec,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import {
  wikiEntryKindSchema,
  type WikiEntryKind,
  characterTermRecordId,
  LORE_TERM_RECORD_ID_PATTERN,
} from '@daoyuan/content/wiki-dataset/identity';
import * as z from 'zod';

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
const termSummaryDataSchema = z.object({
  version: versionKeySchema,
  promptVersion: z.number().int().nonnegative(),
  maxSummaryChars: z.number().int().positive(),
  generatedAt: canonicalTimestampSchema,
  records: termSummaryRecordsSchema,
});

export type TermSummaryQualityIssue = z.infer<typeof termSummaryQualityIssueSchema>;
export type TermSummaryRecord = z.infer<typeof termSummaryRecordSchema>;
/** Normalized in-memory term summary data; persistence always uses TermSummaryEnvelope. */
export type TermSummaryFile = z.infer<typeof termSummaryDataSchema>;
export type TermSummaryEnvelope = SchemaEnvelope<
  typeof TERM_SUMMARY_SCHEMA_VERSION,
  TermSummaryFile
>;

// The flat v1 reader is retired: README "Wire lineages" records why no v1
// bytes can reach this codec.
export const termSummaryFileCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: TERM_SUMMARY_SCHEMA_VERSION,
  dataSchema: termSummaryDataSchema,
});

/** Whether a generated or manual summary may be shown: no baseline text and no recorded quality issue. */
export function isPublishableTermSummary(
  record: Pick<TermSummaryRecord, 'generatedBy' | 'qualityIssues'>,
): boolean {
  return record.generatedBy !== TERM_SUMMARY_GENERATED_BY_BASELINE && record.qualityIssues.length === 0;
}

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
    || !isPublishableTermSummary(record)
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
      ? recordId === characterTermRecordId(record.title)
      : LORE_TERM_RECORD_ID_PATTERN.test(recordId);
    if (!valid) {
      context.addIssue({
        code: 'custom',
        path: [recordId],
        message: `Term summary record id does not match ${record.kind} record`,
      });
    }
  }
}
