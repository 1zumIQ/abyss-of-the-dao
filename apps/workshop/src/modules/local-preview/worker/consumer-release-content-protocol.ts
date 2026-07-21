import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  consumerReleaseAssetPageEnvelopeSchemaV1,
  consumerReleaseContentEnvelopeSchemaV1,
  consumerReleaseEntryDetailPageEnvelopeSchemaV1,
  consumerReleaseEntryIdSchemaV1,
  consumerReleaseEntryPageEnvelopeSchemaV1,
  consumerReleaseReadmePageEnvelopeSchemaV1,
  consumerReleaseStyleDetailPageEnvelopeSchemaV1,
  consumerReleaseStylePageEnvelopeSchemaV1,
  consumerReleaseStylePathSchemaV1,
  MAX_PUBLIC_RELEASE_ASSET_ITEMS,
  REGISTRY_PREVIEW_MAX_ENTRIES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@/modules/registry/domain';

export const WorkshopConsumerReleaseContentSchemaVersion = 1 as const;
export const WORKSHOP_CONSUMER_RELEASE_CONTENT_CHANNEL =
  'consumer-release-content' as const;

const requestIdSchema = z.string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/u);
const continuationIdSchema = requestIdSchema;
const routePackageIdSchema = z.string().min(1).max(512);
const routeVersionSchema = z.string().min(1).max(64);
const textOffsetSchema = z.number().int().nonnegative().safe();

const releaseDocumentBytesSchema = z.custom<Uint8Array>(
  (value) => value instanceof Uint8Array,
  { message: 'Expected ReleaseDocument bytes' },
).refine(
  (value) => value.byteLength <= RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  'ReleaseDocument bytes exceed the client profile',
).transform((value) => Uint8Array.from(value));

export const workshopConsumerReleaseContentViewSchemaV1 = z.discriminatedUnion(
  'kind',
  [
    z.object({
      kind: z.literal('entries'),
      offset: z.number().int().nonnegative()
        .max(REGISTRY_PREVIEW_MAX_ENTRIES).safe(),
    }),
    z.object({
      kind: z.literal('assets'),
      offset: z.number().int().nonnegative()
        .max(MAX_PUBLIC_RELEASE_ASSET_ITEMS).safe(),
    }),
    z.object({
      kind: z.literal('styles'),
      offset: z.number().int().nonnegative()
        .max(REGISTRY_PREVIEW_MAX_ENTRIES).safe(),
    }),
    z.object({
      kind: z.literal('readme'),
      offset: textOffsetSchema,
    }),
    z.object({
      kind: z.literal('entry-detail'),
      entryId: consumerReleaseEntryIdSchemaV1,
      offset: textOffsetSchema,
    }),
    z.object({
      kind: z.literal('style-detail'),
      path: consumerReleaseStylePathSchemaV1,
      offset: textOffsetSchema,
    }),
  ],
);

const commonRequestShape = {
  channel: z.literal(WORKSHOP_CONSUMER_RELEASE_CONTENT_CHANNEL),
  requestId: requestIdSchema,
} as const;

export const workshopConsumerReleaseContentRequestDataSchemaV1 =
  z.discriminatedUnion('kind', [
    z.object({
      ...commonRequestShape,
      kind: z.literal('open'),
      packageId: routePackageIdSchema,
      version: routeVersionSchema,
    }),
    z.object({
      ...commonRequestShape,
      kind: z.literal('complete'),
      continuationId: continuationIdSchema,
      bytes: releaseDocumentBytesSchema,
    }),
    z.object({
      ...commonRequestShape,
      kind: z.literal('query'),
      packageId: routePackageIdSchema,
      version: routeVersionSchema,
      view: workshopConsumerReleaseContentViewSchemaV1,
    }),
    z.object({
      ...commonRequestShape,
      kind: z.literal('cancel'),
    }),
  ]);

const releaseContentFetchResourceSchemaV1 = z.object({
  url: z.url().max(2_560),
  byteLength: z.number().int().positive()
    .max(RELEASE_DOCUMENT_MAX_CANONICAL_BYTES).safe(),
});

export const workshopConsumerReleaseContentResultSchemaV1 =
  z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('overview'),
      projection: consumerReleaseContentEnvelopeSchemaV1,
    }),
    z.object({
      kind: z.literal('entries'),
      projection: consumerReleaseEntryPageEnvelopeSchemaV1,
    }),
    z.object({
      kind: z.literal('assets'),
      projection: consumerReleaseAssetPageEnvelopeSchemaV1,
    }),
    z.object({
      kind: z.literal('styles'),
      projection: consumerReleaseStylePageEnvelopeSchemaV1,
    }),
    z.object({
      kind: z.literal('readme'),
      projection: consumerReleaseReadmePageEnvelopeSchemaV1,
    }),
    z.object({
      kind: z.literal('entry-detail'),
      projection: consumerReleaseEntryDetailPageEnvelopeSchemaV1,
    }),
    z.object({
      kind: z.literal('style-detail'),
      projection: consumerReleaseStyleDetailPageEnvelopeSchemaV1,
    }),
  ]);

export const workshopConsumerReleaseContentErrorCodeSchemaV1 = z.enum([
  'REGISTRY_NOT_READY',
  'SNAPSHOT_EXPIRED',
  'RELEASE_NOT_FOUND',
  'RELEASE_DOCUMENT_INVALID',
  'CONTENT_NOT_LOADED',
  'QUERY_INVALID',
  'CLIENT_PROFILE_LIMIT_EXCEEDED',
  'INTERNAL',
]);

export const workshopConsumerReleaseContentResponseDataSchemaV1 =
  z.discriminatedUnion('status', [
    z.object({
      channel: z.literal(WORKSHOP_CONSUMER_RELEASE_CONTENT_CHANNEL),
      requestId: requestIdSchema,
      status: z.literal('fetch'),
      continuationId: continuationIdSchema,
      resource: releaseContentFetchResourceSchemaV1,
    }),
    z.object({
      channel: z.literal(WORKSHOP_CONSUMER_RELEASE_CONTENT_CHANNEL),
      requestId: requestIdSchema,
      status: z.literal('success'),
      result: workshopConsumerReleaseContentResultSchemaV1,
    }),
    z.object({
      channel: z.literal(WORKSHOP_CONSUMER_RELEASE_CONTENT_CHANNEL),
      requestId: requestIdSchema,
      status: z.literal('error'),
      code: workshopConsumerReleaseContentErrorCodeSchemaV1,
    }),
  ]);

const requestEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConsumerReleaseContentSchemaVersion,
  workshopConsumerReleaseContentRequestDataSchemaV1,
);
const responseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConsumerReleaseContentSchemaVersion,
  workshopConsumerReleaseContentResponseDataSchemaV1,
);

const requestCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopConsumerReleaseContentSchemaVersion,
  dataSchema: workshopConsumerReleaseContentRequestDataSchemaV1,
  persistedSchema: requestEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});
const responseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopConsumerReleaseContentSchemaVersion,
  dataSchema: workshopConsumerReleaseContentResponseDataSchemaV1,
  persistedSchema: responseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type WorkshopConsumerReleaseContentViewV1 = z.infer<
  typeof workshopConsumerReleaseContentViewSchemaV1
>;
export type WorkshopConsumerReleaseContentRequestV1 = z.infer<
  typeof workshopConsumerReleaseContentRequestDataSchemaV1
>;
export type WorkshopConsumerReleaseContentResultV1 = z.infer<
  typeof workshopConsumerReleaseContentResultSchemaV1
>;
export type WorkshopConsumerReleaseContentResponseV1 = z.infer<
  typeof workshopConsumerReleaseContentResponseDataSchemaV1
>;
export type WorkshopConsumerReleaseContentErrorCodeV1 = z.infer<
  typeof workshopConsumerReleaseContentErrorCodeSchemaV1
>;

export function encodeWorkshopConsumerReleaseContentRequest(
  input: WorkshopConsumerReleaseContentRequestV1,
) {
  return requestCodec.encode(input);
}

export function decodeWorkshopConsumerReleaseContentRequest(
  input: unknown,
): WorkshopConsumerReleaseContentRequestV1 {
  return requestCodec.decode(input).data;
}

export function encodeWorkshopConsumerReleaseContentResponse(
  input: WorkshopConsumerReleaseContentResponseV1,
) {
  return responseCodec.encode(input);
}

export function decodeWorkshopConsumerReleaseContentResponse(
  input: unknown,
): WorkshopConsumerReleaseContentResponseV1 {
  return responseCodec.decode(input).data;
}
