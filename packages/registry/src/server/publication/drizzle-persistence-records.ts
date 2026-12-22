import 'server-only';

import { environmentSchema, etagSchema, idempotencyKeySchema, uuidV7Schema } from './persistence-inputs';
import {
  decodeRegistrySnapshotDescriptorWire,
} from '@daoyuan/domain/registry/snapshot';
import {
  registryByteLengthSchema,
  registryGenerationSchema,
  registryIndexPathnameSchemaV1,
  registrySha256Schema,
  registryTrustDomainSchema,
  type RegistrySnapshotDescriptorWireV1,
} from '@daoyuan/domain/registry/authority';
import { publicStoreIdentityForEnvironment } from '@daoyuan/publication/domain/shared';

import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { and, eq, getTableColumns } from 'drizzle-orm';
import { z } from 'zod';

import {
  registrySnapshotPublicationSourceCodec,
  type RegistrySnapshotPublicationSourceEnvelopeV6,
  type RegistrySnapshotPublicationSourceReadData,
} from '@daoyuan/registry/domain/snapshot-publication';
import { isExternalWorkshopPackage } from '@daoyuan/domain/resolution/historical-relations';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import {
  workshopRegistryHeads,
  workshopRegistryHeadProjection,
  workshopRegistryObjects,
  workshopRegistryPublicationRequests,
  workshopRegistrySnapshots,
} from '@daoyuan/database/workshop/schema';
import { findPostgresError } from '@daoyuan/database/workshop/server';
import { advancedTimestamp, type WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import { runServerEffect } from '@daoyuan/monitoring/effect';

import {
  RegistryPublicationPersistenceError,
  registryPublicationFailureCodec,
  type RegistryPublicationEnvironment,
  type RegistryPublicationFailureRead,
  type RegistryPublicationHeadRead,
  type RegistryPublicationObjectRead,
  type RegistryPublicationRequestRead,
  type RegistryPublicationSnapshotRead,
  type RegistryReleasePublicationRequestRead,
} from './persistence';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { compareBinaryText } from '@daoyuan/schema/text';

export type RequestRow = typeof workshopRegistryPublicationRequests.$inferSelect;
export type ObjectRow = typeof workshopRegistryObjects.$inferSelect;
type SnapshotRow = typeof workshopRegistrySnapshots.$inferSelect & Readonly<{
  indexPathname: string;
  indexSha256: string;
  indexByteLength: number;
}>;
type HeadRow = typeof workshopRegistryHeadProjection.$inferSelect;

const sha256Schema = registrySha256Schema;
const safeNonnegativeIntegerSchema = z.number().int().nonnegative().safe();

export const nextUpdatedAt = advancedTimestamp(workshopRegistryPublicationRequests.updatedAt);
export const nextObjectUpdatedAt = advancedTimestamp(workshopRegistryObjects.updatedAt);
export const nextSnapshotUpdatedAt = advancedTimestamp(workshopRegistrySnapshots.updatedAt);
export const nextHeadUpdatedAt = advancedTimestamp(workshopRegistryHeads.updatedAt);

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

function persistenceFailure(error: unknown): RegistryPublicationPersistenceError {
  if (error instanceof RegistryPublicationPersistenceError) return error;
  if (findPostgresError(error, { code: '23505' })) {
    return persistenceError(
      'state_conflict',
      'Registry publication persistence identity conflicts with stored state',
      error,
    );
  }
  if (findPostgresError(error, { code: '23503' })) {
    return persistenceError(
      'state_conflict',
      'Registry publication persistence lineage is unavailable',
      error,
    );
  }
  if (findPostgresError(error, { code: '23514' })) {
    return persistenceError(
      'state_conflict',
      'Registry publication persistence transition was rejected',
      error,
    );
  }
  return persistenceError(
    'infrastructure',
    'Registry publication persistence operation failed',
    error,
  );
}

function isThrownPersistenceError(reason: Cause.Reason<unknown>): reason is Cause.Die {
  return Cause.isDieReason(reason) && reason.defect instanceof RegistryPublicationPersistenceError;
}

/** A persistence error a decoder threw is the port's declared failure, as if raised. */
function declareThrownPersistenceErrors(cause: Cause.Cause<unknown>): Cause.Cause<unknown> {
  return Cause.fromReasons(cause.reasons.map((reason) => (
    isThrownPersistenceError(reason) ? Cause.makeFailReason(reason.defect) : reason
  )));
}

/**
 * Runs one persistence operation for its Promise port. A raised error becomes
 * a typed persistence error, and one already typed passes through, raised or
 * thrown. Any other defect stays a defect: the server bridge records it as
 * one, so the publication step stops on it instead of retrying it as an
 * infrastructure outage.
 */
export function protect<Value>(operation: Effect.Effect<Value, unknown>): Promise<Value> {
  return runServerEffect(operation.pipe(
    Effect.catchCauseIf(
      (cause) => cause.reasons.some(isThrownPersistenceError),
      (cause) => Effect.failCause(declareThrownPersistenceErrors(cause)),
    ),
    Effect.mapError(persistenceFailure),
  ));
}

export function canonicalHash(value: unknown): string {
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
  envelope: RegistrySnapshotPublicationSourceEnvelopeV6;
  source: RegistrySnapshotPublicationSourceReadData;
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

/** Hashes the original stored bytes before decoding them; any mismatch is `data_integrity`. */
function decodeStoredEnvelope<Value>(
  envelope: unknown,
  expectedHash: unknown,
  decode: (envelope: unknown) => Value,
  subject: 'source' | 'failure' | 'descriptor',
): Readonly<{ value: Value; hash: string }> {
  try {
    const hash = sha256Schema.parse(expectedHash);
    if (canonicalHash(envelope) !== hash) {
      throw new TypeError(`Registry publication ${subject} hash mismatch`);
    }
    return Object.freeze({ value: decode(envelope), hash });
  } catch (error) {
    if (
      error instanceof RegistryPublicationPersistenceError
      && error.code === 'data_integrity'
    ) {
      throw error;
    }
    throw persistenceError(
      'data_integrity',
      `Stored Registry publication ${subject} is invalid`,
      error,
    );
  }
}

export function decodeStoredSource(envelope: unknown, expectedHash: unknown): Readonly<{
  envelope: unknown;
  source: RegistrySnapshotPublicationSourceReadData;
  hash: string;
}> {
  const { value, hash } = decodeStoredEnvelope(
    envelope,
    expectedHash,
    (stored) => registrySnapshotPublicationSourceCodec.decode(stored).data,
    'source',
  );
  return Object.freeze({ envelope, source: value, hash });
}

export function normalizeFailure(input: unknown): RegistryPublicationFailureRead {
  try {
    const envelope = registryPublicationFailureCodec.decode(input);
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

function decodeStoredFailure(envelope: unknown, expectedHash: unknown): RegistryPublicationFailureRead | null {
  if (envelope === null && expectedHash === null) return null;
  const { value, hash } = decodeStoredEnvelope(
    envelope,
    expectedHash,
    (stored) => registryPublicationFailureCodec.decode(stored).data,
    'failure',
  );
  return Object.freeze({ envelope, data: value, hash });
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
    const failure = decodeStoredFailure(row.failureEnvelope, row.failureHash);

    const facts = {
      requestId: uuidV7Schema.parse(row.requestId),
      environment,
      trustDomain,
      idempotencyKey: idempotencyKeySchema.parse(row.idempotencyKey),
      sourceAvailabilityRevision: row.sourceAvailabilityRevision,
      sourceChangedAt,
      sourceEnvelope: source.envelope,
      sourceHash: source.hash,
      status: row.status,
      allocatedGeneration: generation,
      failure,
      completedAt: exactIso(row.completedAt),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
    return source.source.kind === 'release_published'
      ? Object.freeze({
          ...facts,
          kind: source.source.kind,
          source: source.source,
          packageRecordId: source.source.package.packageRecordId,
          releaseId: null,
          releasePublicationId: source.source.releasePublicationId,
          plannedReleaseId: source.source.plannedReleaseId,
        })
      : Object.freeze({
          ...facts,
          kind: source.source.kind,
          source: source.source,
          packageRecordId: row.packageRecordId,
          releaseId: row.releaseId,
          releasePublicationId: null,
          plannedReleaseId: null,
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
    const expectedStore = publicStoreIdentityForEnvironment(environment);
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

type SnapshotIndexFacts = Pick<SnapshotRow,
  'trustDomain' | 'indexPathname' | 'indexSha256' | 'indexByteLength'>;

/** Whether a descriptor names exactly this snapshot's generation and Index object. */
export function descriptorMatchesIndex(
  descriptor: RegistrySnapshotDescriptorWireV1,
  snapshot: SnapshotIndexFacts,
  generation: bigint | null,
): boolean {
  return descriptor.trustDomain === snapshot.trustDomain
    && descriptor.generation === generation?.toString()
    && descriptor.indexPath === snapshot.indexPathname
    && descriptor.indexSha256 === snapshot.indexSha256
    && descriptor.indexByteLength === snapshot.indexByteLength;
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
      : decodeStoredEnvelope(
          row.descriptorEnvelope,
          row.descriptorHash,
          decodeRegistrySnapshotDescriptorWire,
          'descriptor',
        );
    if (descriptor !== null && !descriptorMatchesIndex(descriptor.value, row, row.generation)) {
      throw persistenceError('object_conflict', 'Registry descriptor does not match its Index object');
    }
    const failure = decodeStoredFailure(row.failureEnvelope, row.failureHash);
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
      descriptor: descriptor?.value ?? null,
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
    return canonicalJsonEquals(left, right);
  } catch (error) {
    throw persistenceError(
      'data_integrity',
      'Registry publication JSON cannot be compared safely',
      error,
    );
  }
}

export const readRequestRow = Effect.fn('registry.publication.persistence.read-request-row')(function* (
  transaction: WorkshopDatabaseTransaction,
  requestId: string,
  lock = false,
): Effect.fn.Return<RequestRow | null, unknown> {
  const query = transaction.select().from(workshopRegistryPublicationRequests)
    .where(eq(workshopRegistryPublicationRequests.requestId, requestId))
    .limit(1);
  const rows = lock ? (yield* awaitPort(query.for('update'))) : (yield* awaitPort(query));
  return rows[0] ?? null;
});

export const readRequestByIdempotencyKeyRow = Effect.fn('registry.publication.persistence.read-request-by-idempotency-key-row')(function* (
  transaction: WorkshopDatabaseTransaction,
  environment: RegistryPublicationEnvironment,
  idempotencyKey: string,
): Effect.fn.Return<RequestRow | null, unknown> {
  const rows = yield* awaitPort(transaction.select().from(workshopRegistryPublicationRequests)
    .where(and(
      eq(workshopRegistryPublicationRequests.environment, environment),
      eq(workshopRegistryPublicationRequests.idempotencyKey, idempotencyKey),
    ))
    .limit(1));
  return rows[0] ?? null;
});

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

export const readSnapshotByRequestRow = Effect.fn('registry.publication.persistence.read-snapshot-by-request-row')(function* (
  transaction: WorkshopDatabaseTransaction,
  requestId: string,
  lock = false,
): Effect.fn.Return<SnapshotRow | null, unknown> {
  const query = selectSnapshotRows(transaction)
    .where(eq(workshopRegistrySnapshots.requestId, requestId))
    .limit(1);
  const rows = lock ? (yield* awaitPort(query.for('update', { of: workshopRegistrySnapshots }))) : (yield* awaitPort(query));
  return rows[0] ?? null;
});

export const readSnapshotRow = Effect.fn('registry.publication.persistence.read-snapshot-row')(function* (
  transaction: WorkshopDatabaseTransaction,
  snapshotId: string,
  lock = false,
): Effect.fn.Return<SnapshotRow | null, unknown> {
  const query = selectSnapshotRows(transaction)
    .where(eq(workshopRegistrySnapshots.snapshotId, snapshotId))
    .limit(1);
  const rows = lock ? (yield* awaitPort(query.for('update', { of: workshopRegistrySnapshots }))) : (yield* awaitPort(query));
  return rows[0] ?? null;
});

export const readObjectRow = Effect.fn('registry.publication.persistence.read-object-row')(function* (
  transaction: WorkshopDatabaseTransaction,
  objectId: string,
  lock = false,
): Effect.fn.Return<ObjectRow | null, unknown> {
  const query = transaction.select().from(workshopRegistryObjects)
    .where(eq(workshopRegistryObjects.objectId, objectId))
    .limit(1);
  const rows = lock ? (yield* awaitPort(query.for('update'))) : (yield* awaitPort(query));
  return rows[0] ?? null;
});

export const readHeadRow = Effect.fn('registry.publication.persistence.read-head-row')(function* (
  transaction: WorkshopDatabaseTransaction,
  environment: RegistryPublicationEnvironment,
  lock = false,
): Effect.fn.Return<HeadRow | null, unknown> {
  if (lock) {
    const [locked] = yield* awaitPort(transaction.select({
      trustDomain: workshopRegistryHeads.trustDomain,
    }).from(workshopRegistryHeads).where(eq(
      workshopRegistryHeads.trustDomain,
      environment,
    )).limit(1).for('update'));
    if (!locked) return null;
  }
  const [row] = yield* awaitPort(transaction.select().from(
    workshopRegistryHeadProjection,
  ).where(eq(
    workshopRegistryHeadProjection.trustDomain,
    environment,
  )).limit(1));
  return row ?? null;
});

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

type ExpectedRegistryObject = Readonly<{
  environment: RegistryPublicationEnvironment;
  kind: RegistryPublicationObjectRead['kind'];
  releasePublicationId: string | null;
  plannedReleaseId: string | null;
  pathname: string;
  sha256: string;
  byteLength: number;
}>;

/** The stored columns of a canonical, unencoded JSON object, as each kind plans it. */
export function registryObjectValues(expected: ExpectedRegistryObject) {
  return {
    environment: expected.environment,
    trustDomain: expected.environment,
    storeIdentity: publicStoreIdentityForEnvironment(expected.environment),
    kind: expected.kind,
    releasePublicationId: expected.releasePublicationId,
    plannedReleaseId: expected.plannedReleaseId,
    pathname: expected.pathname,
    canonicalSha256: expected.sha256,
    canonicalByteLength: expected.byteLength,
    representationSha256: expected.sha256,
    representationByteLength: expected.byteLength,
    mediaType: 'application/json',
    contentEncoding: null,
  } as const;
}

/** Whether a stored object still has every column its plan gives it. */
export function assertExactObject(
  object: RegistryPublicationObjectRead,
  expected: ExpectedRegistryObject,
): void {
  const values = registryObjectValues(expected);
  if (Object.entries(values).some(([column, value]) => object[column as keyof typeof values] !== value)) {
    throw persistenceError(
      'object_conflict',
      `Registry ${expected.kind} object conflicts with its frozen identity`,
    );
  }
}

/** The ReleaseDocument object a release publication's frozen source names. */
export function releaseDocumentIdentity(
  source: RegistryReleasePublicationRequestRead['source'],
  environment: RegistryPublicationEnvironment,
): ExpectedRegistryObject {
  const { pathname, sha256, byteLength } = source.release.releaseDocument;
  return {
    environment,
    kind: 'release_document',
    releasePublicationId: source.releasePublicationId,
    plannedReleaseId: source.plannedReleaseId,
    pathname,
    sha256,
    byteLength,
  };
}

/** One release's ReleaseDocument object row, which is unique per environment and planned release. */
export const readReleaseDocumentRow = Effect.fn('registry.publication.persistence.read-release-document-row')(function* (
  transaction: WorkshopDatabaseTransaction,
  environment: RegistryPublicationEnvironment,
  plannedReleaseId: string,
  lock?: 'share' | 'update',
): Effect.fn.Return<ObjectRow | null, unknown> {
  const query = transaction.select().from(workshopRegistryObjects).where(and(
    eq(workshopRegistryObjects.environment, environment),
    eq(workshopRegistryObjects.kind, 'release_document'),
    eq(workshopRegistryObjects.plannedReleaseId, plannedReleaseId),
  )).limit(1);
  const [row] = yield* awaitPort(lock === undefined ? query : query.for(lock));
  return row ?? null;
});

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

/**
 * The packages a published release's signed relations name, whose rows the
 * request locks. Only signed package IDs count, as the finalized publication
 * recorded them: `daoyuan.core` and the card components of historical
 * relations own no package row, even where resolution reads a component
 * dependency as the official character-pool DLC.
 */
export function releasePackageRelationIds(
  source: RegistrySnapshotPublicationSourceReadData,
): readonly string[] {
  if (source.kind !== 'release_published') return Object.freeze([]);
  return Object.freeze([...new Set([
    ...Object.keys(source.release.dependencies),
    ...Object.keys(source.release.conflicts),
  ].filter(isExternalWorkshopPackage))]
    .sort(compareBinaryText));
}
