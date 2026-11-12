import {
  registryOpeningDirectoryLocatorSchemaV1,
  registryByteLengthSchema,
  registryGenerationSchema,
  registryIndexPathnameSchemaV1,
  registrySha256Schema,
  registryTrustDomainSchema,
  decodeRegistrySnapshotDescriptorWire,
} from '@daoyuan/domain/registry/snapshot';
import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import { z } from 'zod';

import {
  registrySnapshotPublicationSourceCodec,
  type RegistrySnapshotPublicationSourceDataV4,
  type RegistrySnapshotPublicationSourceEnvelopeV4,
  type RegistrySnapshotPublicationSourceReadData,
} from '@daoyuan/registry/domain/snapshot-publication';
import { cardComponentIdSchemaV1 } from '@daoyuan/domain/resolution/contracts';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import {
  workshopRegistryHeads,
  workshopRegistryHeadProjection,
  workshopRegistryObjects,
  workshopRegistryPublicationRequests,
  workshopRegistrySnapshots,
} from '@daoyuan/database/workshop/schema';
import { findPostgresError } from '@daoyuan/database/workshop/server';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import {
  RegistryPublicationPersistenceError,
  registryPublicationFailureCodec,
  type LockNonterminalRegistryReleaseRequestResult,
  type RegistryPublicationEnvironment,
  type RegistryPublicationFailureRead,
  type RegistryPublicationHeadRead,
  type RegistryPublicationClaim,
  type RegistryPublicationObjectRead,
  type RegistryPublicationRequestRead,
  type RegistryPublicationSnapshotRead,
} from './persistence';

export type RequestRow = typeof workshopRegistryPublicationRequests.$inferSelect;
export type ObjectRow = typeof workshopRegistryObjects.$inferSelect;
type SnapshotRow = typeof workshopRegistrySnapshots.$inferSelect & Readonly<{
  indexPathname: string;
  indexSha256: string;
  indexByteLength: number;
}>;
type HeadRow = typeof workshopRegistryHeadProjection.$inferSelect;

export const uuidV7Schema = z.uuidv7();
export const environmentSchema = z.enum(['preview', 'production']);
const sha256Schema = registrySha256Schema;
const safeNonnegativeIntegerSchema = z.number().int().nonnegative().safe();
/** @alias Publication request IDs are UUIDv7 values. */
export const requestIdSchema = uuidV7Schema;
const claimTokenSchema = uuidV7Schema;
const idempotencyKeySchema = z.string().min(1).max(255).refine(
  (value) => value.trim() === value,
  'Registry idempotency key must not have surrounding whitespace',
);
const claimedBySchema = z.string().trim().min(1).max(255);
const leaseSecondsSchema = z.number().int().min(1).max(3_600);
const isoTimestampSchema = z.iso.datetime();
const objectUrlSchema = z.url().max(2_048).refine(
  (value) => value.startsWith('https://'),
  'Registry object URL must use HTTPS',
);
const etagSchema = z.string().min(1).max(512);

export const prepareInputSchema = z.strictObject({
  requestId: uuidV7Schema,
  environment: environmentSchema,
  trustDomain: registryTrustDomainSchema,
  idempotencyKey: idempotencyKeySchema,
  sourceChangedAt: isoTimestampSchema,
  sourceEnvelope: z.unknown(),
  expectedHeadDescriptorHash: sha256Schema.nullish(),
  packageRecordId: uuidV7Schema.nullish(),
  relatedPackageRecords: z.record(
    z.string().trim().min(1).max(255),
    uuidV7Schema,
  ).optional(),
  releaseDocumentObjectId: uuidV7Schema.nullish(),
});

const claimInputBaseShape = {
  environment: environmentSchema,
  trustDomain: registryTrustDomainSchema,
  claimedBy: claimedBySchema,
  claimToken: claimTokenSchema,
  leaseSeconds: leaseSecondsSchema,
} as const;

export const claimInputSchema = z.discriminatedUnion('claimScope', [
  z.strictObject({
    ...claimInputBaseShape,
    claimScope: z.literal('release'),
    expectedRequestId: requestIdSchema,
  }),
  z.strictObject({
    ...claimInputBaseShape,
    claimScope: z.literal('renewal'),
    expectedRequestId: requestIdSchema,
  }),
  z.strictObject({
    ...claimInputBaseShape,
    claimScope: z.literal('metadata'),
  }),
]);

export const queueInspectionInputSchema = z.strictObject({
  environment: environmentSchema,
  trustDomain: registryTrustDomainSchema,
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

export const fenceSchema = z.strictObject({
  requestId: requestIdSchema,
  claimToken: claimTokenSchema,
});

export const planInputSchema = z.strictObject({
  fence: fenceSchema,
  indexObjectId: uuidV7Schema,
  snapshotId: uuidV7Schema,
  indexSha256: sha256Schema,
  indexByteLength: registryByteLengthSchema,
  openingDirectory: registryOpeningDirectoryLocatorSchemaV1.safeExtend({objectId: uuidV7Schema}).nullable().optional().default(null),
});

export const writtenInputSchema = z.strictObject({
  fence: fenceSchema,
  objectId: uuidV7Schema,
  url: objectUrlSchema,
  etag: etagSchema,
});

export const verifiedInputSchema = z.strictObject({
  fence: fenceSchema,
  objectId: uuidV7Schema,
});

export const snapshotReadyInputSchema = z.strictObject({
  fence: fenceSchema,
  snapshotId: uuidV7Schema,
  descriptorEnvelope: z.unknown(),
});

export const failureInputSchema = z.strictObject({
  requestId: requestIdSchema,
  claimToken: claimTokenSchema,
  failureEnvelope: z.unknown(),
});

export const renewInputSchema = z.strictObject({
  requestId: requestIdSchema,
  claimToken: claimTokenSchema,
  claimedBy: claimedBySchema,
  leaseSeconds: leaseSecondsSchema,
});

export const finalizePostCasInputSchema = z.strictObject({
  fence: fenceSchema,
  snapshotId: uuidV7Schema,
  currentEtag: etagSchema,
});

export const nextUpdatedAt = sql<Date>`greatest(
  statement_timestamp(),
  ${workshopRegistryPublicationRequests.updatedAt} + interval '1 microsecond'
)`;
export const nextObjectUpdatedAt = sql<Date>`greatest(
  statement_timestamp(),
  ${workshopRegistryObjects.updatedAt} + interval '1 microsecond'
)`;
export const nextSnapshotUpdatedAt = sql<Date>`greatest(
  statement_timestamp(),
  ${workshopRegistrySnapshots.updatedAt} + interval '1 microsecond'
)`;
export const nextHeadUpdatedAt = sql<Date>`greatest(
  statement_timestamp(),
  ${workshopRegistryHeads.updatedAt} + interval '1 microsecond'
)`;

export function persistenceError(
  code: ConstructorParameters<typeof RegistryPublicationPersistenceError>[0],
  message: string,
  cause?: unknown,
): RegistryPublicationPersistenceError {
  return new RegistryPublicationPersistenceError(
    code,
    message,
    cause === undefined ? undefined : { cause },
  );
}

export function parseInput<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
): z.output<Schema> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw persistenceError(
      'invalid_input',
      'Registry publication persistence input is invalid',
      result.error,
    );
  }
  return result.data;
}

export async function protect<Value>(operation: () => Promise<Value>): Promise<Value> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof RegistryPublicationPersistenceError) throw error;
    if (findPostgresError(error, { code: '23505' })) {
      throw persistenceError(
        'state_conflict',
        'Registry publication persistence identity conflicts with stored state',
        error,
      );
    }
    if (findPostgresError(error, { code: '23503' })) {
      throw persistenceError(
        'state_conflict',
        'Registry publication persistence lineage is unavailable',
        error,
      );
    }
    if (findPostgresError(error, { code: '23514' })) {
      throw persistenceError(
        'state_conflict',
        'Registry publication persistence transition was rejected',
        error,
      );
    }
    throw persistenceError(
      'infrastructure',
      'Registry publication persistence operation failed',
      error,
    );
  }
}

function canonicalHash(value: unknown): string {
  try {
    return canonicalJsonSha256(value);
  } catch (error) {
    throw persistenceError(
      'data_integrity',
      'Registry publication JSON is not canonicalizable',
      error,
    );
  }
}

export function normalizeSource(input: unknown): Readonly<{
  envelope: RegistrySnapshotPublicationSourceEnvelopeV4;
  source: RegistrySnapshotPublicationSourceDataV4;
  hash: string;
}> {
  try {
    const envelope = registrySnapshotPublicationSourceCodec.decode(input);
    return Object.freeze({
      envelope,
      source: envelope.data,
      hash: canonicalHash(envelope),
    });
  } catch (error) {
    if (error instanceof RegistryPublicationPersistenceError) throw error;
    throw persistenceError(
      'invalid_input',
      'Registry publication source envelope is invalid',
      error,
    );
  }
}

function decodeStoredSource(
  envelopeInput: unknown,
  expectedHashInput: unknown,
): Readonly<{
  envelope: unknown;
  source: RegistrySnapshotPublicationSourceReadData;
  hash: string;
}> {
  try {
    const expectedHash = sha256Schema.parse(expectedHashInput);
    if (canonicalHash(envelopeInput) !== expectedHash) {
      throw new TypeError('Registry publication source hash mismatch');
    }
    const decoded = registrySnapshotPublicationSourceCodec.decode(envelopeInput);
    return Object.freeze({
      envelope: envelopeInput,
      source: decoded.data,
      hash: expectedHash,
    });
  } catch (error) {
    if (
      error instanceof RegistryPublicationPersistenceError
      && error.code === 'data_integrity'
    ) {
      throw error;
    }
    throw persistenceError(
      'data_integrity',
      'Stored Registry publication source is invalid',
      error,
    );
  }
}

export function normalizeFailure(input: unknown): RegistryPublicationFailureRead {
  try {
    const decoded = registryPublicationFailureCodec.decode(input);
    const envelope = registryPublicationFailureCodec.encode(decoded.data);
    return Object.freeze({
      envelope,
      data: envelope.data,
      hash: canonicalHash(envelope),
    });
  } catch (error) {
    if (error instanceof RegistryPublicationPersistenceError) throw error;
    throw persistenceError(
      'invalid_input',
      'Registry publication failure envelope is invalid',
      error,
    );
  }
}

function decodeStoredFailure(
  envelopeInput: unknown,
  hashInput: unknown,
): RegistryPublicationFailureRead {
  try {
    const hash = sha256Schema.parse(hashInput);
    if (canonicalHash(envelopeInput) !== hash) {
      throw new TypeError('Registry publication failure hash mismatch');
    }
    const decoded = registryPublicationFailureCodec.decode(envelopeInput);
    return Object.freeze({ envelope: envelopeInput, data: decoded.data, hash });
  } catch (error) {
    if (
      error instanceof RegistryPublicationPersistenceError
      && error.code === 'data_integrity'
    ) {
      throw error;
    }
    throw persistenceError(
      'data_integrity',
      'Stored Registry publication failure is invalid',
      error,
    );
  }
}

function exactIso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function sourceFrozenChangedAt(
  source: RegistrySnapshotPublicationSourceReadData,
): string | null {
  switch (source.kind) {
    case 'release_published':
      return source.release.publishedAt;
    case 'package_withdrawn':
    case 'package_restored':
    case 'release_yanked':
    case 'release_restored':
      return source.availabilityUpdatedAt;
    case 'publisher_profile_changed':
      return source.publicProjectionChangedAt;
    case 'card_manifests_changed':
    case 'snapshot_renewal':
      return null;
  }
}

export function assertSourceChangedAtMatchesSource(
  sourceChangedAt: string,
  source: RegistrySnapshotPublicationSourceReadData,
  errorCode: 'invalid_input' | 'data_integrity',
): void {
  const frozenChangedAt = sourceFrozenChangedAt(source);
  if (
    frozenChangedAt !== null
    && new Date(sourceChangedAt).toISOString()
      !== new Date(frozenChangedAt).toISOString()
  ) {
    throw persistenceError(
      errorCode,
      'Registry request source timestamp does not match its frozen source',
    );
  }
}

export function decodeRequestRow(row: RequestRow): RegistryPublicationRequestRead {
  try {
    const environment = environmentSchema.parse(row.environment);
    const trustDomain = registryTrustDomainSchema.parse(row.trustDomain);
    if (environment !== trustDomain) {
      throw new TypeError('Registry request environment mismatch');
    }
    const source = decodeStoredSource(row.sourceEnvelope, row.sourceHash);
    if (source.source.kind !== row.kind) {
      throw new TypeError('Registry request kind mismatch');
    }
    const sourceChangedAt = row.sourceChangedAt?.toISOString()
      ?? (() => { throw new TypeError('Registry source timestamp is missing'); })();
    assertSourceChangedAtMatchesSource(
      sourceChangedAt,
      source.source,
      'data_integrity',
    );
    const lineage = sourceLineage(source.source, row.packageRecordId);
    if (
      row.packageRecordId !== lineage.packageRecordId
      || row.releaseId !== lineage.releaseId
      || row.releasePublicationId !== lineage.releasePublicationId
      || row.plannedReleaseId !== lineage.plannedReleaseId
      || row.sourceAvailabilityRevision !== lineage.sourceAvailabilityRevision
    ) {
      throw new TypeError('Registry request source lineage mismatch');
    }
    const generation = row.allocatedGeneration === null
      ? null
      : registryGenerationSchema.parse(row.allocatedGeneration.toString());
    const failure = row.failureEnvelope === null && row.failureHash === null
      ? null
      : decodeStoredFailure(row.failureEnvelope, row.failureHash);
    if ((row.failureEnvelope === null) !== (row.failureHash === null)) {
      throw new TypeError('Registry request failure is incomplete');
    }

    return Object.freeze({
      requestId: uuidV7Schema.parse(row.requestId),
      environment,
      trustDomain,
      kind: row.kind,
      idempotencyKey: idempotencyKeySchema.parse(row.idempotencyKey),
      packageRecordId: row.packageRecordId,
      releaseId: row.releaseId,
      releasePublicationId: row.releasePublicationId,
      plannedReleaseId: row.plannedReleaseId,
      sourceAvailabilityRevision: row.sourceAvailabilityRevision,
      sourceChangedAt,
      sourceEnvelope: source.envelope,
      source: source.source,
      sourceHash: source.hash,
      queueOrdinal: registryGenerationSchema.parse(row.queueOrdinal.toString()),
      status: row.status,
      allocatedGeneration: generation,
      attemptCount: safeNonnegativeIntegerSchema.parse(row.attemptCount),
      claimToken: row.claimToken,
      claimedBy: row.claimedBy,
      leaseExpiresAt: exactIso(row.leaseExpiresAt),
      failure,
      completedAt: exactIso(row.completedAt),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof RegistryPublicationPersistenceError) throw error;
    throw persistenceError(
      'data_integrity',
      'Stored Registry publication request is invalid',
      error,
    );
  }
}

export function decodeObjectRow(row: ObjectRow): RegistryPublicationObjectRead {
  try {
    const environment = environmentSchema.parse(row.environment);
    const trustDomain = registryTrustDomainSchema.parse(row.trustDomain);
    if (environment !== trustDomain) {
      throw new TypeError('Registry object environment mismatch');
    }
    const expectedStore = environment === 'production'
      ? 'workshop-blob-public'
      : 'workshop-preview-blob-public';
    if (row.storeIdentity !== expectedStore || row.mediaType !== 'application/json') {
      throw new TypeError('Registry object store identity is invalid');
    }
    if (row.contentEncoding !== null && row.contentEncoding !== 'br') {
      throw new TypeError('Registry object content encoding is invalid');
    }
    return Object.freeze({
      objectId: uuidV7Schema.parse(row.objectId),
      environment,
      trustDomain,
      storeIdentity: expectedStore,
      kind: row.kind,
      releasePublicationId: row.releasePublicationId,
      plannedReleaseId: row.plannedReleaseId,
      pathname: row.pathname,
      canonicalSha256: sha256Schema.parse(row.canonicalSha256),
      canonicalByteLength: registryByteLengthSchema.parse(row.canonicalByteLength),
      representationSha256: sha256Schema.parse(row.representationSha256),
      representationByteLength: registryByteLengthSchema.parse(
        row.representationByteLength,
      ),
      mediaType: 'application/json',
      contentEncoding: row.contentEncoding,
      status: row.status,
      url: row.url,
      etag: row.etag,
      writtenAt: exactIso(row.writtenAt),
      verifiedAt: exactIso(row.verifiedAt),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  } catch (error) {
    throw persistenceError(
      'data_integrity',
      'Stored Registry publication object is invalid',
      error,
    );
  }
}

function decodeDescriptor(
  descriptorInput: unknown,
  descriptorHashInput: unknown,
): Readonly<{
  descriptor: ReturnType<typeof decodeRegistrySnapshotDescriptorWire>;
  hash: string;
}> {
  try {
    const hash = sha256Schema.parse(descriptorHashInput);
    if (canonicalHash(descriptorInput) !== hash) {
      throw new TypeError('Registry descriptor hash mismatch');
    }
    return Object.freeze({
      descriptor: decodeRegistrySnapshotDescriptorWire(descriptorInput),
      hash,
    });
  } catch (error) {
    if (
      error instanceof RegistryPublicationPersistenceError
      && error.code === 'data_integrity'
    ) {
      throw error;
    }
    throw persistenceError(
      'data_integrity',
      'Stored Registry snapshot descriptor is invalid',
      error,
    );
  }
}

export function decodeSnapshotRow(row: SnapshotRow): RegistryPublicationSnapshotRead {
  try {
    const environment = environmentSchema.parse(row.environment);
    const trustDomain = registryTrustDomainSchema.parse(row.trustDomain);
    if (environment !== trustDomain) {
      throw new TypeError('Registry snapshot environment mismatch');
    }
    const descriptor = row.descriptorEnvelope === null && row.descriptorHash === null
      ? null
      : decodeDescriptor(row.descriptorEnvelope, row.descriptorHash);
    if (descriptor !== null && (
      descriptor.descriptor.trustDomain !== trustDomain
      || descriptor.descriptor.generation !== row.generation.toString()
      || descriptor.descriptor.indexPath !== row.indexPathname
      || descriptor.descriptor.indexSha256 !== row.indexSha256
      || descriptor.descriptor.indexByteLength !== row.indexByteLength
    )) {
      throw persistenceError('object_conflict', 'Registry descriptor does not match its Index object');
    }
    if ((row.descriptorEnvelope === null) !== (row.descriptorHash === null)) {
      throw new TypeError('Registry snapshot descriptor is incomplete');
    }
    const failure = row.failureEnvelope === null && row.failureHash === null
      ? null
      : decodeStoredFailure(row.failureEnvelope, row.failureHash);
    if ((row.failureEnvelope === null) !== (row.failureHash === null)) {
      throw new TypeError('Registry snapshot failure is incomplete');
    }
    return Object.freeze({
      snapshotId: uuidV7Schema.parse(row.snapshotId),
      requestId: uuidV7Schema.parse(row.requestId),
      previousSnapshotId: row.previousSnapshotId,
      environment,
      trustDomain,
      generation: registryGenerationSchema.parse(row.generation.toString()),
      sourceHash: sha256Schema.parse(row.sourceHash),
      indexObjectId: uuidV7Schema.parse(row.indexObjectId),
      openingDirectoryObjectId: row.openingDirectoryObjectId ?? null,
      indexPathname: registryIndexPathnameSchemaV1.parse(row.indexPathname),
      indexSha256: sha256Schema.parse(row.indexSha256),
      indexByteLength: registryByteLengthSchema.parse(row.indexByteLength),
      status: row.status,
      descriptor: descriptor?.descriptor ?? null,
      descriptorHash: descriptor?.hash ?? null,
      expectedCurrentEtag: row.expectedCurrentEtag,
      expectedHeadRevision: row.expectedHeadRevision,
      publishedPointerEtag: row.publishedPointerEtag,
      objectsVerifiedAt: exactIso(row.objectsVerifiedAt),
      publishedAt: exactIso(row.publishedAt),
      failedAt: exactIso(row.failedAt),
      failure,
      recordedAt: row.recordedAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof RegistryPublicationPersistenceError) throw error;
    throw persistenceError(
      'data_integrity',
      'Stored Registry publication snapshot is invalid',
      error,
    );
  }
}

export function decodeHeadRow(row: HeadRow): RegistryPublicationHeadRead {
  try {
    const environment = environmentSchema.parse(row.environment);
    const trustDomain = registryTrustDomainSchema.parse(row.trustDomain);
    if (environment !== trustDomain) {
      throw new TypeError('Registry head environment mismatch');
    }
    return Object.freeze({
      trustDomain,
      environment,
      snapshotId: uuidV7Schema.parse(row.snapshotId),
      generation: registryGenerationSchema.parse(row.generation.toString()),
      indexPathname: registryIndexPathnameSchemaV1.parse(row.indexPathname),
      indexSha256: sha256Schema.parse(row.indexSha256),
      descriptorHash: sha256Schema.parse(row.descriptorHash),
      currentEtag: etagSchema.parse(row.currentEtag),
      revision: safeNonnegativeIntegerSchema.parse(row.revision),
      updatedAt: row.updatedAt.toISOString(),
    });
  } catch (error) {
    throw persistenceError(
      'data_integrity',
      'Stored Registry publication head is invalid',
      error,
    );
  }
}

export function storeIdentity(environment: RegistryPublicationEnvironment) {
  return environment === 'production'
    ? 'workshop-blob-public' as const
    : 'workshop-preview-blob-public' as const;
}

export function ensureExactEnvironment(
  environment: RegistryPublicationEnvironment,
  trustDomain: RegistryPublicationEnvironment,
): void {
  if (environment !== trustDomain) {
    throw persistenceError(
      'invalid_input',
      'Registry environment and trust domain must match exactly',
    );
  }
}

export function canonicalEqual(left: unknown, right: unknown): boolean {
  try {
    return requireCanonicalJson(left) === requireCanonicalJson(right);
  } catch (error) {
    throw persistenceError(
      'data_integrity',
      'Registry publication JSON cannot be compared safely',
      error,
    );
  }
}

export async function acquireWriterLock(
  transaction: WorkshopDatabaseTransaction,
  trustDomain: RegistryPublicationEnvironment,
): Promise<void> {
  await transaction.execute(sql`
    select pg_advisory_xact_lock(
      hashtextextended(${'daoyuan.workshop.registry:' + trustDomain}, 0)
    )
  `);
}

export async function readRequestRow(
  transaction: WorkshopDatabaseTransaction,
  requestId: string,
  lock = false,
): Promise<RequestRow | null> {
  const query = transaction.select().from(workshopRegistryPublicationRequests)
    .where(eq(workshopRegistryPublicationRequests.requestId, requestId))
    .limit(1);
  const rows = lock ? await query.for('update') : await query;
  return rows[0] ?? null;
}

export async function readRequestByIdempotencyKeyRow(
  transaction: WorkshopDatabaseTransaction,
  environment: RegistryPublicationEnvironment,
  idempotencyKey: string,
): Promise<RequestRow | null> {
  const rows = await transaction.select().from(workshopRegistryPublicationRequests)
    .where(and(
      eq(workshopRegistryPublicationRequests.environment, environment),
      eq(workshopRegistryPublicationRequests.idempotencyKey, idempotencyKey),
    ))
    .limit(1);
  return rows[0] ?? null;
}

export function selectSnapshotRows(transaction: WorkshopDatabaseTransaction) {
  return transaction.select({
    ...getTableColumns(workshopRegistrySnapshots),
    indexPathname: workshopRegistryObjects.pathname,
    indexSha256: workshopRegistryObjects.canonicalSha256,
    indexByteLength: workshopRegistryObjects.canonicalByteLength,
  }).from(workshopRegistrySnapshots).innerJoin(workshopRegistryObjects, and(
    eq(workshopRegistryObjects.objectId, workshopRegistrySnapshots.indexObjectId),
    eq(workshopRegistryObjects.environment, workshopRegistrySnapshots.environment),
  ));
}

export async function readSnapshotByRequestRow(
  transaction: WorkshopDatabaseTransaction,
  requestId: string,
  lock = false,
): Promise<SnapshotRow | null> {
  const query = selectSnapshotRows(transaction)
    .where(eq(workshopRegistrySnapshots.requestId, requestId))
    .limit(1);
  const rows = lock ? await query.for('update', { of: workshopRegistrySnapshots }) : await query;
  return rows[0] ?? null;
}

export async function readSnapshotRow(
  transaction: WorkshopDatabaseTransaction,
  snapshotId: string,
  lock = false,
): Promise<SnapshotRow | null> {
  const query = selectSnapshotRows(transaction)
    .where(eq(workshopRegistrySnapshots.snapshotId, snapshotId))
    .limit(1);
  const rows = lock ? await query.for('update', { of: workshopRegistrySnapshots }) : await query;
  return rows[0] ?? null;
}

export async function readObjectRow(
  transaction: WorkshopDatabaseTransaction,
  objectId: string,
  lock = false,
): Promise<ObjectRow | null> {
  const query = transaction.select().from(workshopRegistryObjects)
    .where(eq(workshopRegistryObjects.objectId, objectId))
    .limit(1);
  const rows = lock ? await query.for('update') : await query;
  return rows[0] ?? null;
}

export async function readHeadRow(
  transaction: WorkshopDatabaseTransaction,
  environment: RegistryPublicationEnvironment,
  lock = false,
): Promise<HeadRow | null> {
  if (lock) {
    const [locked] = await transaction.select({
      trustDomain: workshopRegistryHeads.trustDomain,
    }).from(workshopRegistryHeads).where(eq(
      workshopRegistryHeads.trustDomain,
      environment,
    )).limit(1).for('update');
    if (!locked) return null;
  }
  const [row] = await transaction.select().from(
    workshopRegistryHeadProjection,
  ).where(eq(
    workshopRegistryHeadProjection.trustDomain,
    environment,
  )).limit(1);
  return row ?? null;
}

export function asClaimedRequest(
  request: RegistryPublicationRequestRead,
): RegistryPublicationClaim['request'] {
  if (
    request.status !== 'running'
    || request.allocatedGeneration === null
    || request.claimToken === null
    || request.claimedBy === null
    || request.leaseExpiresAt === null
  ) {
    throw persistenceError('data_integrity', 'Claimed Registry request is incomplete');
  }
  return Object.freeze({
    ...request,
    status: 'running' as const,
    allocatedGeneration: request.allocatedGeneration,
    claimToken: request.claimToken,
    claimedBy: request.claimedBy,
    leaseExpiresAt: request.leaseExpiresAt,
  });
}

export function asNonterminalReleaseRequest(
  request: RegistryPublicationRequestRead,
): Extract<LockNonterminalRegistryReleaseRequestResult, { status: 'found' }>['request'] {
  if (
    request.kind !== 'release_published'
    || request.source.kind !== 'release_published'
    || (request.status !== 'pending' && request.status !== 'running')
    || request.releasePublicationId === null
    || request.plannedReleaseId === null
  ) {
    throw persistenceError(
      'data_integrity',
      'Nonterminal Registry release request has incomplete lineage',
    );
  }
  return Object.freeze({
    ...request,
    kind: request.kind,
    status: request.status,
    releasePublicationId: request.releasePublicationId,
    plannedReleaseId: request.plannedReleaseId,
  });
}

export function sourceLineage(
  source: RegistrySnapshotPublicationSourceReadData,
  packageRecordIdInput: string | null | undefined,
): Readonly<{
  packageRecordId: string | null;
  releaseId: string | null;
  releasePublicationId: string | null;
  plannedReleaseId: string | null;
  sourceAvailabilityRevision: number | null;
}> {
  switch (source.kind) {
    case 'release_published':
      if (
        packageRecordIdInput !== undefined
        && packageRecordIdInput !== null
        && packageRecordIdInput !== source.package.packageRecordId
      ) {
        throw persistenceError(
          'invalid_input',
          'Registry release source package lineage does not match',
        );
      }
      return Object.freeze({
        packageRecordId: source.package.packageRecordId,
        releaseId: null,
        releasePublicationId: source.releasePublicationId,
        plannedReleaseId: source.plannedReleaseId,
        sourceAvailabilityRevision: 0,
      });
    case 'package_withdrawn':
    case 'package_restored':
      if (
        packageRecordIdInput !== undefined
        && packageRecordIdInput !== null
        && packageRecordIdInput !== source.packageRecordId
      ) {
        throw persistenceError(
          'invalid_input',
          'Registry package source lineage does not match',
        );
      }
      return Object.freeze({
        packageRecordId: source.packageRecordId,
        releaseId: null,
        releasePublicationId: null,
        plannedReleaseId: null,
        sourceAvailabilityRevision: source.availabilityRevision,
      });
    case 'release_yanked':
    case 'release_restored':
      if (packageRecordIdInput === undefined || packageRecordIdInput === null) {
        throw persistenceError(
          'invalid_input',
          'Registry release availability source requires its package record',
        );
      }
      return Object.freeze({
        packageRecordId: packageRecordIdInput,
        releaseId: source.releaseId,
        releasePublicationId: null,
        plannedReleaseId: null,
        sourceAvailabilityRevision: source.availabilityRevision,
      });
    default:
      if (packageRecordIdInput !== undefined && packageRecordIdInput !== null) {
        throw persistenceError(
          'invalid_input',
          'Registry global source must not claim package lineage',
        );
      }
      return Object.freeze({
        packageRecordId: null,
        releaseId: null,
        releasePublicationId: null,
        plannedReleaseId: null,
        sourceAvailabilityRevision: null,
      });
  }
}

export function assertExactRequestReplay(
  existing: RegistryPublicationRequestRead,
  expected: Readonly<{
    environment: RegistryPublicationEnvironment;
    trustDomain: RegistryPublicationEnvironment;
    idempotencyKey: string;
    sourceChangedAt: string;
    source: RegistrySnapshotPublicationSourceReadData;
    lineage: ReturnType<typeof sourceLineage>;
  }>,
): void {
  if (
    existing.environment !== expected.environment
    || existing.trustDomain !== expected.trustDomain
    || existing.idempotencyKey !== expected.idempotencyKey
    || existing.sourceChangedAt !== new Date(expected.sourceChangedAt).toISOString()
    // Stored bytes/hash were verified by decodeStoredSource. Compare their
    // normalized facts so a schema upgrade does not change request identity.
    || !canonicalEqual(existing.source, expected.source)
    || existing.packageRecordId !== expected.lineage.packageRecordId
    || existing.releaseId !== expected.lineage.releaseId
    || existing.releasePublicationId !== expected.lineage.releasePublicationId
    || existing.plannedReleaseId !== expected.lineage.plannedReleaseId
    || existing.sourceAvailabilityRevision
      !== expected.lineage.sourceAvailabilityRevision
  ) {
    throw persistenceError(
      'state_conflict',
      'Registry idempotency key already identifies a different request',
    );
  }
}

export function assertExactReleaseDocument(
  object: RegistryPublicationObjectRead,
  source: Extract<RegistrySnapshotPublicationSourceReadData, {
    kind: 'release_published';
  }>,
  environment: RegistryPublicationEnvironment,
): void {
  const locator = source.release.releaseDocument;
  if (
    object.environment !== environment
    || object.trustDomain !== environment
    || object.storeIdentity !== storeIdentity(environment)
    || object.kind !== 'release_document'
    || object.releasePublicationId !== source.releasePublicationId
    || object.plannedReleaseId !== source.plannedReleaseId
    || object.pathname !== locator.pathname
    || object.canonicalSha256 !== locator.sha256
    || object.canonicalByteLength !== locator.byteLength
    || object.representationSha256 !== locator.sha256
    || object.representationByteLength !== locator.byteLength
    || object.mediaType !== 'application/json'
    || object.contentEncoding !== null
  ) {
    throw persistenceError(
      'object_conflict',
      'Registry ReleaseDocument ledger conflicts with its frozen source',
    );
  }
}

export function assertExactIndexObject(
  object: RegistryPublicationObjectRead,
  expected: Readonly<{
    environment: RegistryPublicationEnvironment;
    pathname: string;
    sha256: string;
    byteLength: number;
  }>,
): void {
  if (
    object.environment !== expected.environment
    || object.trustDomain !== expected.environment
    || object.storeIdentity !== storeIdentity(expected.environment)
    || object.kind !== 'index'
    || object.releasePublicationId !== null
    || object.plannedReleaseId !== null
    || object.pathname !== expected.pathname
    || object.canonicalSha256 !== expected.sha256
    || object.canonicalByteLength !== expected.byteLength
    || object.representationSha256 !== expected.sha256
    || object.representationByteLength !== expected.byteLength
    || object.mediaType !== 'application/json'
    || object.contentEncoding !== null
  ) {
    throw persistenceError(
      'object_conflict',
      'Registry Index object identity conflicts with stored content',
    );
  }
}

export function sourcePackageId(
  source: RegistrySnapshotPublicationSourceReadData,
): string | null {
  switch (source.kind) {
    case 'release_published':
      return source.package.packageId;
    case 'package_withdrawn':
      return source.package.packageId;
    case 'package_restored':
      return source.package.packageId;
    case 'release_yanked':
    case 'release_restored':
      return source.packageId;
    default:
      return null;
  }
}

export function releasePackageRelationIds(
  source: RegistrySnapshotPublicationSourceReadData,
): readonly string[] {
  if (source.kind !== 'release_published') return Object.freeze([]);
  return Object.freeze([...new Set([
    ...Object.keys(source.release.dependencies),
    ...Object.keys(source.release.conflicts),
  ].filter((targetId) => !cardComponentIdSchemaV1.safeParse(targetId).success))]
    .sort(compareBinaryText));
}
