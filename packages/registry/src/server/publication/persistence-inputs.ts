import 'server-only';

import * as z from 'zod';
import { registryOpeningDirectoryLocatorSchemaV1 } from '@daoyuan/domain/registry/snapshot';
import { registryByteLengthSchema, registrySha256Schema, registryTrustDomainSchema } from '@daoyuan/domain/registry/authority';
import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import { REGISTRY_CONSUMER_CACHE_REFRESH_MAX_REQUESTS } from '@daoyuan/registry/domain/consumer-cache-invalidation';

export const uuidV7Schema = z.uuidv7();
/** @alias A publication environment is its Registry's trust domain. */
export const environmentSchema = registryTrustDomainSchema;
/** @alias Publication request IDs are UUIDv7 values. */
export const requestIdSchema = uuidV7Schema;
export const idempotencyKeySchema = z.string().min(1).max(255).refine(
  (value) => value.trim() === value,
  'Registry idempotency key must not have surrounding whitespace',
);
const isoTimestampSchema = z.iso.datetime();
const objectUrlSchema = z.url().max(2_048).refine(
  (value) => value.startsWith('https://'),
  'Registry object URL must use HTTPS',
);
export const etagSchema = z.string().min(1).max(512);

export const prepareInputSchema = z.strictObject({
  // Candidate ID when this is the first handoff for this idempotency key.
  requestId: requestIdSchema,
  environment: environmentSchema,
  trustDomain: registryTrustDomainSchema,
  idempotencyKey: idempotencyKeySchema,
  sourceChangedAt: isoTimestampSchema,
  sourceEnvelope: z.unknown(),
  // Maintenance CAS. Null means the durable head must be absent.
  expectedHeadDescriptorHash: registrySha256Schema.nullish(),
  packageRecordId: uuidV7Schema.nullish(),
  // Public IDs to immutable record IDs for transaction locks only.
  relatedPackageRecords: z.record(
    z.string().trim().min(1).max(255),
    uuidV7Schema,
  ).optional(),
  releaseDocumentObjectId: uuidV7Schema.nullish(),
});

export const idempotencyReadInputSchema = z.strictObject({
  environment: environmentSchema,
  idempotencyKey: idempotencyKeySchema,
});

export const nonterminalReleaseReadInputSchema = z.strictObject({
  environment: environmentSchema,
  trustDomain: registryTrustDomainSchema,
  releasePublicationId: uuidV7Schema,
});

export const packageWithdrawalReservationInputSchema = z.strictObject({
  packageRecordId: uuidV7Schema,
  environment: environmentSchema,
  trustDomain: registryTrustDomainSchema,
});

export const planInputSchema = z.strictObject({
  requestId: requestIdSchema,
  // Candidate object and snapshot IDs are ignored on exact replay.
  indexObjectId: uuidV7Schema,
  snapshotId: uuidV7Schema,
  indexSha256: registrySha256Schema,
  indexByteLength: registryByteLengthSchema,
  openingDirectory: registryOpeningDirectoryLocatorSchemaV1.safeExtend({ objectId: uuidV7Schema }).nullable().optional().default(null),
  // Null when the composition had no previous Index to compare.
  publisherProjectionChanged: z.boolean().nullable().optional().default(null),
});

export const verifiedInputSchema = z.strictObject({
  requestId: requestIdSchema,
  objectId: uuidV7Schema,
});

export const writtenInputSchema = verifiedInputSchema.extend({
  url: objectUrlSchema,
  etag: etagSchema,
});

export const snapshotReadyInputSchema = z.strictObject({
  requestId: requestIdSchema,
  snapshotId: uuidV7Schema,
  descriptorEnvelope: z.unknown(),
});

export const failureInputSchema = z.strictObject({
  requestId: requestIdSchema,
  failureEnvelope: z.unknown(),
});

export const finalizePostCasInputSchema = z.strictObject({
  requestId: requestIdSchema,
  snapshotId: uuidV7Schema,
  // Strong ETag returned by the committed current-pointer write.
  currentEtag: etagSchema,
});

export const packagesInputSchema = z.strictObject({
  environment: environmentSchema,
  packageRecordIds: z.array(uuidV7Schema).max(REGISTRY_CONSUMER_CACHE_REFRESH_MAX_REQUESTS),
  publisherIds: z.array(publisherIdSchema).max(REGISTRY_CONSUMER_CACHE_REFRESH_MAX_REQUESTS),
});
