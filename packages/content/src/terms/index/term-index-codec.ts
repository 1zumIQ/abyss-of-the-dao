import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';
import {
  isRegisteredVersionKey,
  type ConcreteVersionKey,
} from '@daoyuan/content/versioning';
import { wikiEntryKindSchema } from '@daoyuan/content/wiki-dataset/identity';
import { z } from 'zod';

export const TERM_INDEX_SCHEMA_VERSION = 3 as const;

const trimmedNonEmptyStringSchema = z.string()
  .transform((value) => value.trim())
  .pipe(z.string().min(1));

const generatedAtSchema = z.string()
  .refine((value) => Number.isFinite(Date.parse(value)), 'Expected a valid timestamp')
  .transform((value) => new Date(value).toISOString());

const originSchema = z.string()
  .refine(isHttpOrigin, 'Expected an HTTP(S) origin')
  .transform((value) => new URL(value).origin);

const sourceVersionSchema = z.custom<ConcreteVersionKey>(
  isRegisteredVersionKey,
  'Expected a registered catalog version',
);

export const termRecordSchema = z.object({
  id: trimmedNonEmptyStringSchema,
  kind: wikiEntryKindSchema,
  title: trimmedNonEmptyStringSchema,
  terms: z.array(trimmedNonEmptyStringSchema)
    .min(1)
    .transform((terms) => Array.from(new Set(terms))),
  summary: z.string().transform((value) => value.trim()),
  href: trimmedNonEmptyStringSchema,
  embedHref: trimmedNonEmptyStringSchema,
  imageThumb: trimmedNonEmptyStringSchema.optional(),
  imageThumbSize: z.object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  }).optional(),
  category: trimmedNonEmptyStringSchema.optional(),
  priority: z.number().finite().optional(),
});

export const termIndexDataSchema = z.object({
  sourceVersion: sourceVersionSchema,
  generatedAt: generatedAtSchema,
  canonicalOrigin: originSchema,
  assetOrigin: originSchema,
  appOrigin: originSchema,
  records: z.array(termRecordSchema),
}).superRefine((index, context) => {
  const recordIds = new Set<string>();
  index.records.forEach((record, recordIndex) => {
    if (recordIds.has(record.id)) {
      context.addIssue({
        code: 'custom',
        path: ['records', recordIndex, 'id'],
        message: `Duplicate term record id: ${record.id}`,
      });
    }
    recordIds.add(record.id);
  });
});

const termIndexV1Schema = z.object({
  schemaVersion: z.literal(1),
  sourceVersion: sourceVersionSchema,
  generatedAt: generatedAtSchema,
  canonicalOrigin: originSchema,
  records: z.array(termRecordSchema),
});

const termIndexV2Schema = z.object({
  schemaVersion: z.literal(2),
  sourceVersion: sourceVersionSchema,
  generatedAt: generatedAtSchema,
  canonicalOrigin: originSchema,
  assetOrigin: originSchema,
  appOrigin: originSchema,
  records: z.array(termRecordSchema),
});

const termIndexV3Schema = createEnvelopeSchema(
  TERM_INDEX_SCHEMA_VERSION,
  termIndexDataSchema,
);

const persistedTermIndexSchema = z.discriminatedUnion('schemaVersion', [
  termIndexV1Schema,
  termIndexV2Schema,
  termIndexV3Schema,
]);

export type TermKind = z.infer<typeof termRecordSchema>['kind'];
export type TermRecord = z.infer<typeof termRecordSchema>;
export type TermIndex = z.infer<typeof termIndexDataSchema>;
export type TermIndexEnvelope = SchemaEnvelope<typeof TERM_INDEX_SCHEMA_VERSION, TermIndex>;

type PersistedTermIndex = z.infer<typeof persistedTermIndexSchema>;

export const termIndexCodec = createVersionedEnvelopeCodec<
  typeof TERM_INDEX_SCHEMA_VERSION,
  TermIndex,
  PersistedTermIndex
>({
  schemaVersion: TERM_INDEX_SCHEMA_VERSION,
  dataSchema: termIndexDataSchema,
  persistedSchema: persistedTermIndexSchema,
  migrate: migrateTermIndex,
});

export function decodeTermIndex(value: unknown): TermIndexEnvelope {
  return termIndexCodec.decode(value);
}

export function decodeTermIndexJson(source: string): TermIndexEnvelope {
  return termIndexCodec.decodeJson(source);
}

export function encodeTermIndex(index: TermIndex): TermIndexEnvelope {
  return termIndexCodec.encode(index);
}

function migrateTermIndex(persisted: PersistedTermIndex): TermIndex {
  if (persisted.schemaVersion === 1) {
    return {
      sourceVersion: persisted.sourceVersion,
      generatedAt: persisted.generatedAt,
      canonicalOrigin: persisted.canonicalOrigin,
      assetOrigin: persisted.canonicalOrigin,
      appOrigin: persisted.canonicalOrigin,
      records: persisted.records,
    };
  }

  if (persisted.schemaVersion === 2) {
    return {
      sourceVersion: persisted.sourceVersion,
      generatedAt: persisted.generatedAt,
      canonicalOrigin: persisted.canonicalOrigin,
      assetOrigin: persisted.assetOrigin,
      appOrigin: persisted.appOrigin,
      records: persisted.records,
    };
  }

  return persisted.data;
}

function isHttpOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:')
      && url.username === ''
      && url.password === ''
      && url.pathname === '/'
      && url.search === ''
      && url.hash === '';
  } catch {
    return false;
  }
}
