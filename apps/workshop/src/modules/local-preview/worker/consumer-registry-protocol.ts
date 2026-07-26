import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  consumerDirectoryPageEnvelopeSchemaV2,
  consumerExactReleasePageEnvelopeSchemaV1,
  consumerPackagePageEnvelopeSchemaV1,
  consumerPublisherPageEnvelopeSchemaV2,
  packageListQueryEnvelopeSchemaV1,
  publisherPackageListQueryEnvelopeSchemaV1,
} from '@/modules/registry/domain';

export const WorkshopConsumerRegistryRequestSchemaVersion = 1 as const;
export const WorkshopConsumerRegistryResponseSchemaVersion = 1 as const;
export const WORKSHOP_CONSUMER_REGISTRY_CHANNEL = 'consumer-registry' as const;

const requestIdSchema = z.string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/u);
const routePackageIdSchema = z.string().min(1).max(512);
const routePublisherIdSchema = z.string().min(1).max(512);
const routeVersionSchema = z.string().min(1).max(64);

export const workshopConsumerRegistryQuerySchemaV1 = z.discriminatedUnion(
  'kind',
  [
    z.object({
      kind: z.literal('directory'),
      query: packageListQueryEnvelopeSchemaV1,
    }),
    z.object({
      kind: z.literal('publisher'),
      publisherId: routePublisherIdSchema,
      query: publisherPackageListQueryEnvelopeSchemaV1,
    }),
    z.object({
      kind: z.literal('latest-package'),
      packageId: routePackageIdSchema,
    }),
    z.object({
      kind: z.literal('exact-release'),
      packageId: routePackageIdSchema,
      version: routeVersionSchema,
    }),
  ],
);

export const workshopConsumerRegistryRequestDataSchemaV1 = z.object({
  channel: z.literal(WORKSHOP_CONSUMER_REGISTRY_CHANNEL),
  requestId: requestIdSchema,
  query: workshopConsumerRegistryQuerySchemaV1,
});

export const workshopConsumerRegistryQueryResultSchemaV1 = z.discriminatedUnion(
  'kind',
  [
    z.object({
      kind: z.literal('directory'),
      projection: consumerDirectoryPageEnvelopeSchemaV2,
    }),
    z.object({
      kind: z.literal('publisher'),
      projection: consumerPublisherPageEnvelopeSchemaV2,
    }),
    z.object({
      kind: z.literal('latest-package'),
      projection: consumerPackagePageEnvelopeSchemaV1,
    }),
    z.object({
      kind: z.literal('exact-release'),
      projection: consumerExactReleasePageEnvelopeSchemaV1,
    }),
    z.object({
      kind: z.literal('not-found'),
      resource: z.enum(['publisher', 'package', 'release']),
    }),
  ],
);

export const workshopConsumerRegistryErrorCodeSchemaV1 = z.enum([
  'REGISTRY_NOT_READY',
  'QUERY_INVALID',
  'INTERNAL',
]);

export const workshopConsumerRegistryResponseDataSchemaV1 = z.discriminatedUnion(
  'status',
  [
    z.object({
      channel: z.literal(WORKSHOP_CONSUMER_REGISTRY_CHANNEL),
      requestId: requestIdSchema,
      status: z.literal('success'),
      result: workshopConsumerRegistryQueryResultSchemaV1,
    }),
    z.object({
      channel: z.literal(WORKSHOP_CONSUMER_REGISTRY_CHANNEL),
      requestId: requestIdSchema,
      status: z.literal('error'),
      code: workshopConsumerRegistryErrorCodeSchemaV1,
    }),
  ],
);

const requestEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConsumerRegistryRequestSchemaVersion,
  workshopConsumerRegistryRequestDataSchemaV1,
);

const responseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConsumerRegistryResponseSchemaVersion,
  workshopConsumerRegistryResponseDataSchemaV1,
);

const requestCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopConsumerRegistryRequestSchemaVersion,
  dataSchema: workshopConsumerRegistryRequestDataSchemaV1,
  persistedSchema: requestEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

const responseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopConsumerRegistryResponseSchemaVersion,
  dataSchema: workshopConsumerRegistryResponseDataSchemaV1,
  persistedSchema: responseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type WorkshopConsumerRegistryQueryV1 = z.infer<
  typeof workshopConsumerRegistryQuerySchemaV1
>;
export type WorkshopConsumerRegistryRequestV1 = z.infer<
  typeof workshopConsumerRegistryRequestDataSchemaV1
>;
export type WorkshopConsumerRegistryQueryResultV1 = z.infer<
  typeof workshopConsumerRegistryQueryResultSchemaV1
>;
export type WorkshopConsumerRegistryResponseV1 = z.infer<
  typeof workshopConsumerRegistryResponseDataSchemaV1
>;
export type WorkshopConsumerRegistryErrorCodeV1 = z.infer<
  typeof workshopConsumerRegistryErrorCodeSchemaV1
>;

export function encodeWorkshopConsumerRegistryRequest(
  input: WorkshopConsumerRegistryRequestV1,
) {
  return requestCodec.encode(input);
}

export function decodeWorkshopConsumerRegistryRequest(
  input: unknown,
): WorkshopConsumerRegistryRequestV1 {
  return requestCodec.decode(input).data;
}

export function encodeWorkshopConsumerRegistryResponse(
  input: WorkshopConsumerRegistryResponseV1,
) {
  return responseCodec.encode(input);
}

export function decodeWorkshopConsumerRegistryResponse(
  input: unknown,
): WorkshopConsumerRegistryResponseV1 {
  return responseCodec.decode(input).data;
}
