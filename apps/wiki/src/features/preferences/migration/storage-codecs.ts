import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

export const MIGRATION_MARKER_SCHEMA_VERSION = 1 as const;

const timestampSchema = z.iso.datetime();
const legacyTimestampSchema = timestampSchema.transform((data) => ({
  schemaVersion: 0 as const,
  data,
}));

export const migrationTimestampStorageCodec = createVersionedEnvelopeCodec({
  schemaVersion: MIGRATION_MARKER_SCHEMA_VERSION,
  dataSchema: timestampSchema,
  persistedSchema: z.union([
    createEnvelopeSchema(MIGRATION_MARKER_SCHEMA_VERSION, timestampSchema),
    legacyTimestampSchema,
  ]),
  migrate: (persisted) => persisted.data,
});

const legacyDismissedSchema = z.literal('1').transform(() => ({
  schemaVersion: 0 as const,
  data: true as const,
}));
const legacyJsonDismissedSchema = z.literal(1).transform(() => ({
  schemaVersion: 0 as const,
  data: true as const,
}));

export const migrationDismissedStorageCodec = createVersionedEnvelopeCodec({
  schemaVersion: MIGRATION_MARKER_SCHEMA_VERSION,
  dataSchema: z.literal(true),
  persistedSchema: z.union([
    createEnvelopeSchema(MIGRATION_MARKER_SCHEMA_VERSION, z.literal(true)),
    legacyDismissedSchema,
    legacyJsonDismissedSchema,
  ]),
  migrate: (persisted) => persisted.data,
});

function decodeTimestamp(raw: string): string | undefined {
  const result = migrationTimestampStorageCodec.safeDecodeJsonOrLegacyScalar(raw);
  return result.success ? result.data.data : undefined;
}

export function decodeMigrationTimestampMarker(raw: string): string | undefined {
  return decodeTimestamp(raw);
}

export function encodeMigrationTimestampMarker(timestamp: string): string {
  return migrationTimestampStorageCodec.encodeJson(timestamp);
}

export function decodeMigrationDismissedMarker(raw: string): true | undefined {
  const result = migrationDismissedStorageCodec.safeDecodeJsonOrLegacyScalar(raw);
  return result.success ? result.data.data : undefined;
}

export function encodeMigrationDismissedMarker(): string {
  return migrationDismissedStorageCodec.encodeJson(true);
}
