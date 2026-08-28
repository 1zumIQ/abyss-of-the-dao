import 'server-only';

import { z } from 'zod';

import {
  WorkshopRegistryProtocolSchemaVersion,
  packageListQueryEnvelopeSchemaV1,
  publisherPackageListQueryEnvelopeSchemaV1,
  registryTargetsQueryEnvelopeSchemaV1,
  type PackageListQueryV1,
  type PublisherPackageListQueryV1,
  type RegistryTargetsQueryV1,
} from '@/modules/registry/domain';

const LIMIT_PATTERN = /^(?:[1-9]|[1-9]\d|100)$/u;
const packageListQueryKeySchema = z.enum([
  'schemaVersion',
  'query',
  'type',
  'tag',
  'cursor',
  'limit',
]);
const publisherPackageListQueryKeySchema = z.enum([
  'schemaVersion',
  'query',
  'cursor',
  'limit',
]);
const registryTargetsQueryKeySchema = z.enum([
  'schemaVersion',
  'query',
  'cursor',
  'limit',
]);

function readQueryValues(
  request: Request,
  keySchema: z.ZodType<string>,
): Map<string, string> | null {
  let entries: [string, string][];
  try {
    entries = Array.from(new URL(request.url).searchParams.entries());
  } catch {
    return null;
  }

  const values = new Map<string, string>();
  for (const [key, value] of entries) {
    if (!keySchema.safeParse(key).success || values.has(key)) return null;
    values.set(key, value);
  }
  const schemaVersion = values.get('schemaVersion');
  if (
    schemaVersion !== undefined
    && schemaVersion !== String(WorkshopRegistryProtocolSchemaVersion)
  ) {
    return null;
  }
  return values;
}

function readLimit(values: ReadonlyMap<string, string>): number | undefined | null {
  const value = values.get('limit');
  if (value === undefined) return undefined;
  return LIMIT_PATTERN.test(value) ? Number(value) : null;
}

export function parseWorkshopRegistryPackageListQuery(
  request: Request,
): PackageListQueryV1 | null {
  const values = readQueryValues(request, packageListQueryKeySchema);
  if (!values) return null;

  const data: Record<string, unknown> = {};
  const query = values.get('query');
  if (query !== undefined) data.query = query;
  const type = values.get('type');
  if (type !== undefined) data.type = type;
  const tag = values.get('tag');
  if (tag !== undefined) data.tag = tag;
  const cursor = values.get('cursor');
  if (cursor !== undefined) data.cursor = cursor;
  const limit = readLimit(values);
  if (limit === null) return null;
  if (limit !== undefined) data.limit = limit;

  const parsed = packageListQueryEnvelopeSchemaV1.safeParse({
    schemaVersion: WorkshopRegistryProtocolSchemaVersion,
    data,
  });
  return parsed.success ? parsed.data : null;
}

export function parseWorkshopRegistryPublisherPackageListQuery(
  request: Request,
): PublisherPackageListQueryV1 | null {
  const values = readQueryValues(request, publisherPackageListQueryKeySchema);
  if (!values) return null;

  const data: Record<string, unknown> = {};
  const query = values.get('query');
  if (query !== undefined) data.query = query;
  const cursor = values.get('cursor');
  if (cursor !== undefined) data.cursor = cursor;
  const limit = readLimit(values);
  if (limit === null) return null;
  if (limit !== undefined) data.limit = limit;

  const parsed = publisherPackageListQueryEnvelopeSchemaV1.safeParse({
    schemaVersion: WorkshopRegistryProtocolSchemaVersion,
    data,
  });
  return parsed.success ? parsed.data : null;
}

export function parseWorkshopRegistryTargetsQuery(
  request: Request,
): RegistryTargetsQueryV1 | null {
  const values = readQueryValues(request, registryTargetsQueryKeySchema);
  if (!values) return null;
  const limit = readLimit(values);
  if (limit === null) return null;
  const data: Record<string, unknown> = {};
  const query = values.get('query');
  if (query !== undefined) data.query = query;
  const cursor = values.get('cursor');
  if (cursor !== undefined) data.cursor = cursor;
  if (limit !== undefined) data.limit = limit;
  const parsed = registryTargetsQueryEnvelopeSchemaV1.safeParse({
    schemaVersion: WorkshopRegistryProtocolSchemaVersion,
    data,
  });
  return parsed.success ? parsed.data : null;
}
