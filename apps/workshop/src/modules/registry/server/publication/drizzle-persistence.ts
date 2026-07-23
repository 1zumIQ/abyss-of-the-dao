import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  and,
  asc,
  eq,
  inArray,
  lte,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';

import type { WorkshopDatabaseTransaction } from '@/platform/database/server';
import {
  decodeRegistrySnapshotDescriptorWire,
  encodeRegistryCanonicalJson,
  migrateRegistryAvailablePackageV1ToCurrent,
  registryAvailablePackageSchemaV2,
  registryByteLengthSchema,
  registryGenerationSchema,
  registryIndexPathnameSchemaV1,
  registrySha256Schema,
  registrySnapshotDescriptorWireSchemaV1,
  registrySnapshotPublicationSourceCodec,
  registryTrustDomainSchema,
  type RegistrySnapshotPublicationSourceDataV2,
  type RegistrySnapshotPublicationSourceEnvelopeV2,
  type RegistrySnapshotPublicationSourceReadData,
} from '@/modules/registry/domain';
import {
  cardComponentIdSchemaV1,
  compareBinaryText,
} from '@/modules/resolution/domain';
import {
  workshopPackageReleaseRegistryStates,
  workshopPackageReleases,
  workshopPackages,
  workshopReleasePublications,
  workshopRegistryHeads,
  workshopRegistryObjects,
  workshopRegistryPublicationRequests,
  workshopRegistrySnapshots,
} from '@/platform/database/schema';
import { findPostgresError } from '@/platform/database/server';

import {
  RegistryPublicationPersistenceError,
  registryPublicationFailureCodec,
  type ClaimRegistryPublicationRequestInput,
  type ClaimRegistryPublicationRequestResult,
  type FinalizeRegistryPostCasInput,
  type FinalizeRegistryPostCasResult,
  type LockNonterminalRegistryReleaseRequestInput,
  type LockNonterminalRegistryReleaseRequestResult,
  type PlanRegistryIndexSnapshotInput,
  type PlanRegistryIndexSnapshotResult,
  type PrepareRegistryPublicationRequestInput,
  type PrepareRegistryPublicationRequestResult,
  type RecordRegistryObjectVerifiedInput,
  type RecordRegistryObjectWrittenInput,
  type RecordRegistryPreCasFailureInput,
  type RecordRegistrySnapshotReadyInput,
  type RegistryPostCasReconciliationState,
  type RegistryPublicationEnvironment,
  type RegistryPublicationFailureRead,
  type RegistryPublicationFence,
  type RegistryPublicationHeadRead,
  type RegistryPublicationClaim,
  type RegistryPublicationObjectRead,
  type RegistryPublicationPersistence,
  type RegistryPublicationRequestRead,
  type RegistryPackageWithdrawalReservationRead,
  type RegistryReleasePackageProjectionRead,
  type RegistryPublicationSnapshotRead,
} from './persistence';
import { createDrizzleRegistryAvailabilityAuthorityPersistence } from './drizzle-governance-producer';

type RequestRow = typeof workshopRegistryPublicationRequests.$inferSelect;
type ObjectRow = typeof workshopRegistryObjects.$inferSelect;
type SnapshotRow = typeof workshopRegistrySnapshots.$inferSelect;
type HeadRow = typeof workshopRegistryHeads.$inferSelect;
type RegistryStateRow = typeof workshopPackageReleaseRegistryStates.$inferSelect;

const uuidV7Schema = z.uuidv7();
const environmentSchema = z.enum(['preview', 'production']);
const sha256Schema = registrySha256Schema;
const safeNonnegativeIntegerSchema = z.number().int().nonnegative().safe();
const requestIdSchema = uuidV7Schema;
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

const prepareInputSchema = z.strictObject({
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

const claimInputSchema = z.discriminatedUnion('claimScope', [
  z.strictObject({
    ...claimInputBaseShape,
    claimScope: z.literal('release'),
    expectedRequestId: requestIdSchema,
  }),
  z.strictObject({
    ...claimInputBaseShape,
    claimScope: z.literal('metadata'),
  }),
]);

const idempotencyReadInputSchema = z.strictObject({
  environment: environmentSchema,
  idempotencyKey: idempotencyKeySchema,
});

const nonterminalReleaseReadInputSchema = z.strictObject({
  environment: environmentSchema,
  trustDomain: registryTrustDomainSchema,
  releasePublicationId: uuidV7Schema,
});

const packageWithdrawalReservationInputSchema = z.strictObject({
  packageRecordId: uuidV7Schema,
  environment: environmentSchema,
  trustDomain: registryTrustDomainSchema,
});

const fenceSchema = z.strictObject({
  requestId: requestIdSchema,
  claimToken: claimTokenSchema,
});

const planInputSchema = z.strictObject({
  fence: fenceSchema,
  indexObjectId: uuidV7Schema,
  snapshotId: uuidV7Schema,
  indexSha256: sha256Schema,
  indexByteLength: registryByteLengthSchema,
});

const writtenInputSchema = z.strictObject({
  fence: fenceSchema,
  objectId: uuidV7Schema,
  url: objectUrlSchema,
  etag: etagSchema,
});

const verifiedInputSchema = z.strictObject({
  fence: fenceSchema,
  objectId: uuidV7Schema,
});

const snapshotReadyInputSchema = z.strictObject({
  fence: fenceSchema,
  snapshotId: uuidV7Schema,
  descriptorEnvelope: z.unknown(),
});

const failureInputSchema = z.strictObject({
  requestId: requestIdSchema,
  claimToken: claimTokenSchema,
  failureEnvelope: z.unknown(),
});

const renewInputSchema = z.strictObject({
  requestId: requestIdSchema,
  claimToken: claimTokenSchema,
  claimedBy: claimedBySchema,
  leaseSeconds: leaseSecondsSchema,
});

const finalizePostCasInputSchema = z.strictObject({
  fence: fenceSchema,
  snapshotId: uuidV7Schema,
  currentEtag: etagSchema,
});

const nextUpdatedAt = sql<Date>`greatest(
  statement_timestamp(),
  ${workshopRegistryPublicationRequests.updatedAt} + interval '1 microsecond'
)`;
const nextObjectUpdatedAt = sql<Date>`greatest(
  statement_timestamp(),
  ${workshopRegistryObjects.updatedAt} + interval '1 microsecond'
)`;
const nextSnapshotUpdatedAt = sql<Date>`greatest(
  statement_timestamp(),
  ${workshopRegistrySnapshots.updatedAt} + interval '1 microsecond'
)`;
const nextHeadUpdatedAt = sql<Date>`greatest(
  statement_timestamp(),
  ${workshopRegistryHeads.updatedAt} + interval '1 microsecond'
)`;

function persistenceError(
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

function parseInput<Schema extends z.ZodType>(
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

async function protect<Value>(operation: () => Promise<Value>): Promise<Value> {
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
    return createHash('sha256')
      .update(requireCanonicalJson(value), 'utf8')
      .digest('hex');
  } catch (error) {
    throw persistenceError(
      'data_integrity',
      'Registry publication JSON is not canonicalizable',
      error,
    );
  }
}

function normalizeSource(input: unknown): Readonly<{
  envelope: RegistrySnapshotPublicationSourceEnvelopeV2;
  source: RegistrySnapshotPublicationSourceDataV2;
  hash: string;
}> {
  try {
    const current = registrySnapshotPublicationSourceCodec.currentSchema.parse(input);
    const envelope = registrySnapshotPublicationSourceCodec.encode(current.data);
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

function normalizeFailure(input: unknown): RegistryPublicationFailureRead {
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

function decodeRequestRow(row: RequestRow): RegistryPublicationRequestRead {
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
      sourceChangedAt: row.sourceChangedAt?.toISOString()
        ?? (() => { throw new TypeError('Registry source timestamp is missing'); })(),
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

function decodeObjectRow(row: ObjectRow): RegistryPublicationObjectRead {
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

function decodeSnapshotRow(row: SnapshotRow): RegistryPublicationSnapshotRead {
  try {
    const environment = environmentSchema.parse(row.environment);
    const trustDomain = registryTrustDomainSchema.parse(row.trustDomain);
    if (environment !== trustDomain) {
      throw new TypeError('Registry snapshot environment mismatch');
    }
    const descriptor = row.descriptorEnvelope === null && row.descriptorHash === null
      ? null
      : decodeDescriptor(row.descriptorEnvelope, row.descriptorHash);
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
      indexPathname: registryIndexPathnameSchemaV1.parse(row.indexPathname),
      indexSha256: sha256Schema.parse(row.indexSha256),
      indexByteLength: registryByteLengthSchema.parse(row.indexByteLength),
      status: row.status,
      descriptor: descriptor?.descriptor ?? null,
      descriptorHash: descriptor?.hash ?? null,
      signatureAlgorithm: row.signatureAlgorithm === null
        ? null
        : z.literal('Ed25519').parse(row.signatureAlgorithm),
      signingKeyId: row.signingKeyId,
      descriptorCreatedAt: exactIso(row.descriptorCreatedAt),
      descriptorExpiresAt: exactIso(row.descriptorExpiresAt),
      expectedCurrentEtag: row.expectedCurrentEtag,
      expectedHeadRevision: row.expectedHeadRevision,
      currentEtag: row.currentEtag,
      objectsVerifiedAt: exactIso(row.objectsVerifiedAt),
      pointerSwitchedAt: exactIso(row.pointerSwitchedAt),
      publishedAt: exactIso(row.publishedAt),
      supersededAt: exactIso(row.supersededAt),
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

function decodeHeadRow(row: HeadRow): RegistryPublicationHeadRead {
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

function storeIdentity(environment: RegistryPublicationEnvironment) {
  return environment === 'production'
    ? 'workshop-blob-public' as const
    : 'workshop-preview-blob-public' as const;
}

function ensureExactEnvironment(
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

function canonicalEqual(left: unknown, right: unknown): boolean {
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

async function acquireWriterLock(
  transaction: WorkshopDatabaseTransaction,
  trustDomain: RegistryPublicationEnvironment,
): Promise<void> {
  await transaction.execute(sql`
    select pg_advisory_xact_lock(
      hashtextextended(${'daoyuan.workshop.registry:' + trustDomain}, 0)
    )
  `);
}

async function readRequestRow(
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

async function readRequestByIdempotencyKeyRow(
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

async function readSnapshotByRequestRow(
  transaction: WorkshopDatabaseTransaction,
  requestId: string,
  lock = false,
): Promise<SnapshotRow | null> {
  const query = transaction.select().from(workshopRegistrySnapshots)
    .where(eq(workshopRegistrySnapshots.requestId, requestId))
    .limit(1);
  const rows = lock ? await query.for('update') : await query;
  return rows[0] ?? null;
}

async function readSnapshotRow(
  transaction: WorkshopDatabaseTransaction,
  snapshotId: string,
  lock = false,
): Promise<SnapshotRow | null> {
  const query = transaction.select().from(workshopRegistrySnapshots)
    .where(eq(workshopRegistrySnapshots.snapshotId, snapshotId))
    .limit(1);
  const rows = lock ? await query.for('update') : await query;
  return rows[0] ?? null;
}

async function readObjectRow(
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

async function readReleaseDocumentObject(
  transaction: WorkshopDatabaseTransaction,
  fence: RegistryPublicationFence,
): Promise<RegistryPublicationObjectRead> {
  const request = decodeRequestRow(await requireLiveFence(transaction, fence));
  if (
    request.kind !== 'release_published'
    || request.source.kind !== 'release_published'
    || request.releasePublicationId === null
    || request.plannedReleaseId === null
  ) {
    throw persistenceError(
      'state_conflict',
      'Registry request does not own a ReleaseDocument object',
    );
  }
  const rows = await transaction.select().from(workshopRegistryObjects).where(and(
    eq(workshopRegistryObjects.environment, request.environment),
    eq(workshopRegistryObjects.trustDomain, request.trustDomain),
    eq(workshopRegistryObjects.kind, 'release_document'),
    eq(
      workshopRegistryObjects.releasePublicationId,
      request.releasePublicationId,
    ),
    eq(workshopRegistryObjects.plannedReleaseId, request.plannedReleaseId),
  )).limit(2).for('update');
  if (rows.length === 0) {
    throw persistenceError(
      'data_integrity',
      'Registry request ReleaseDocument object is missing',
    );
  }
  if (rows.length !== 1) {
    throw persistenceError(
      'data_integrity',
      'Registry request owns multiple ReleaseDocument objects',
    );
  }
  const object = decodeObjectRow(rows[0]!);
  assertExactReleaseDocument(object, request.source, request.environment);
  return object;
}

async function readHeadRow(
  transaction: WorkshopDatabaseTransaction,
  environment: RegistryPublicationEnvironment,
  lock = false,
): Promise<HeadRow | null> {
  const query = transaction.select().from(workshopRegistryHeads)
    .where(eq(workshopRegistryHeads.environment, environment))
    .limit(1);
  const rows = lock ? await query.for('update') : await query;
  return rows[0] ?? null;
}

async function requireLiveFence(
  transaction: WorkshopDatabaseTransaction,
  fenceInput: RegistryPublicationFence,
): Promise<RequestRow> {
  const fence = parseInput(fenceSchema, fenceInput);
  const row = await readRequestRow(transaction, fence.requestId, true);
  if (row === null) {
    throw persistenceError('not_found', 'Registry publication request was not found');
  }
  const [lease] = await transaction.select({
    live: sql<boolean>`${row.leaseExpiresAt} > statement_timestamp()`,
  }).from(workshopRegistryPublicationRequests).where(
    eq(workshopRegistryPublicationRequests.requestId, row.requestId),
  ).limit(1);
  if (
    row.status !== 'running'
    || row.claimToken !== fence.claimToken
    || !lease?.live
  ) {
    throw persistenceError('fence_lost', 'Registry publication claim is no longer live');
  }
  return row;
}

function asClaimedRequest(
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

function asNonterminalReleaseRequest(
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

function sourceLineage(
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
        sourceAvailabilityRevision: 'sourceSchemaVersion' in source
          ? null
          : source.availabilityRevision,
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

function assertExactRequestReplay(
  existing: RegistryPublicationRequestRead,
  expected: Readonly<{
    environment: RegistryPublicationEnvironment;
    trustDomain: RegistryPublicationEnvironment;
    idempotencyKey: string;
    sourceChangedAt: string;
    sourceEnvelope: RegistrySnapshotPublicationSourceEnvelopeV2;
    sourceHash: string;
    lineage: ReturnType<typeof sourceLineage>;
  }>,
): void {
  if (
    existing.environment !== expected.environment
    || existing.trustDomain !== expected.trustDomain
    || existing.idempotencyKey !== expected.idempotencyKey
    || existing.sourceChangedAt !== new Date(expected.sourceChangedAt).toISOString()
    || existing.sourceHash !== expected.sourceHash
    || !canonicalEqual(existing.sourceEnvelope, expected.sourceEnvelope)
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

function assertExactReleaseDocument(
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

function assertExactIndexObject(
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

function sourcePackageId(
  source: RegistrySnapshotPublicationSourceReadData,
): string | null {
  switch (source.kind) {
    case 'release_published':
      return source.package.packageId;
    case 'package_withdrawn':
      return 'sourceSchemaVersion' in source
        ? source.packageId
        : source.package.packageId;
    case 'package_restored':
      return source.package.packageId;
    case 'release_yanked':
    case 'release_restored':
      return source.packageId;
    default:
      return null;
  }
}

function releasePackageRelationIds(
  source: RegistrySnapshotPublicationSourceReadData,
): readonly string[] {
  if (source.kind !== 'release_published') return Object.freeze([]);
  return Object.freeze([...new Set([
    ...Object.keys(source.release.dependencies),
    ...Object.keys(source.release.conflicts),
  ].filter((targetId) => !cardComponentIdSchemaV1.safeParse(targetId).success))]
    .sort(compareBinaryText));
}

async function lockRequestSourcePackages(
  transaction: WorkshopDatabaseTransaction,
  source: RegistrySnapshotPublicationSourceReadData,
  packageRecordId: string | null,
  relatedPackageRecordsInput: Readonly<Record<string, string>> | undefined,
): Promise<boolean> {
  const relatedPackageRecords = relatedPackageRecordsInput ?? {};
  const relatedEntries = Object.entries(relatedPackageRecords)
    .sort(([left], [right]) => compareBinaryText(left, right));
  const expectedRelationIds = releasePackageRelationIds(source);
  const expectedSourcePackageId = sourcePackageId(source);
  if (
    relatedEntries.length !== expectedRelationIds.length
    || relatedEntries.some(([packageId], index) => packageId !== expectedRelationIds[index])
    || new Set(relatedEntries.map(([, recordId]) => recordId)).size
      !== relatedEntries.length
    || relatedEntries.some(([packageId, recordId]) => (
      packageId === expectedSourcePackageId || recordId === packageRecordId
    ))
    || (source.kind !== 'release_published' && relatedEntries.length !== 0)
  ) {
    throw persistenceError(
      'invalid_input',
      'Registry request package relation locks do not match its frozen source',
    );
  }

  const packageRecordIds = [...new Set([
    ...(packageRecordId === null ? [] : [packageRecordId]),
    ...relatedEntries.map(([, recordId]) => recordId),
  ])].sort(compareBinaryText);
  if (packageRecordIds.length === 0) return true;

  const rows = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    deletedAt: workshopPackages.deletedAt,
  }).from(workshopPackages).where(inArray(
    workshopPackages.packageRecordId,
    packageRecordIds,
  )).orderBy(asc(workshopPackages.packageRecordId)).for('update');
  const byRecordId = new Map(rows.map((row) => [row.packageRecordId, row]));
  return !(
    rows.length !== packageRecordIds.length
    || (packageRecordId !== null && (
      expectedSourcePackageId === null
      || byRecordId.get(packageRecordId)?.packageId !== expectedSourcePackageId
    ))
    || relatedEntries.some(([packageId, recordId]) => (
      byRecordId.get(recordId)?.packageId !== packageId
    ))
    || (source.kind === 'release_published' && rows.some(({ deletedAt }) => (
      deletedAt !== null
    )))
  );
}

async function readExactPreparedRequest(
  transaction: WorkshopDatabaseTransaction,
  input: z.output<typeof prepareInputSchema>,
  normalized: ReturnType<typeof normalizeSource>,
  lineage: ReturnType<typeof sourceLineage>,
): Promise<PrepareRegistryPublicationRequestResult | null> {
  const requestRow = await readRequestByIdempotencyKeyRow(
    transaction,
    input.environment,
    input.idempotencyKey,
  );
  if (requestRow === null) return null;
  const request = decodeRequestRow(requestRow);
  assertExactRequestReplay(request, {
    environment: input.environment,
    trustDomain: input.trustDomain,
    idempotencyKey: input.idempotencyKey,
    sourceChangedAt: input.sourceChangedAt,
    sourceEnvelope: normalized.envelope,
    sourceHash: normalized.hash,
    lineage,
  });

  let releaseDocumentObject: RegistryPublicationObjectRead | null = null;
  if (normalized.source.kind === 'release_published') {
    const [objectRow] = await transaction.select().from(workshopRegistryObjects)
      .where(and(
        eq(workshopRegistryObjects.environment, input.environment),
        eq(workshopRegistryObjects.plannedReleaseId, normalized.source.plannedReleaseId),
        eq(workshopRegistryObjects.kind, 'release_document'),
      ))
      .limit(1);
    if (objectRow === undefined) {
      throw persistenceError(
        'object_conflict',
        'Registry ReleaseDocument ledger is missing for an exact request replay',
      );
    }
    releaseDocumentObject = decodeObjectRow(objectRow);
    assertExactReleaseDocument(
      releaseDocumentObject,
      normalized.source,
      input.environment,
    );
  }
  return Object.freeze({
    changed: false,
    request,
    releaseDocumentObject,
  });
}

async function lockNonterminalReleaseRequest(
  transaction: WorkshopDatabaseTransaction,
  inputValue: LockNonterminalRegistryReleaseRequestInput,
): Promise<LockNonterminalRegistryReleaseRequestResult> {
  const input = parseInput(nonterminalReleaseReadInputSchema, inputValue);
  ensureExactEnvironment(input.environment, input.trustDomain);
  await acquireWriterLock(transaction, input.trustDomain);

  const rows = await transaction.select()
    .from(workshopRegistryPublicationRequests)
    .where(and(
      eq(workshopRegistryPublicationRequests.environment, input.environment),
      eq(workshopRegistryPublicationRequests.trustDomain, input.trustDomain),
      eq(workshopRegistryPublicationRequests.kind, 'release_published'),
      eq(
        workshopRegistryPublicationRequests.releasePublicationId,
        input.releasePublicationId,
      ),
      inArray(workshopRegistryPublicationRequests.status, ['pending', 'running']),
    ))
    .orderBy(
      asc(workshopRegistryPublicationRequests.queueOrdinal),
      asc(workshopRegistryPublicationRequests.requestId),
    )
    .limit(2)
    .for('update');
  if (rows.length === 0) return Object.freeze({ status: 'none' });
  if (rows.length > 1) {
    return Object.freeze({
      status: 'reconciliation_required',
      requestIds: Object.freeze(rows.map(({ requestId }) => requestId)),
    });
  }
  return Object.freeze({
    status: 'found',
    request: asNonterminalReleaseRequest(decodeRequestRow(rows[0]!)),
  });
}

async function prepareRequest(
  transaction: WorkshopDatabaseTransaction,
  inputValue: PrepareRegistryPublicationRequestInput,
  publication: RegistryPublicationPersistence<WorkshopDatabaseTransaction>,
): Promise<PrepareRegistryPublicationRequestResult> {
  const input = parseInput(prepareInputSchema, inputValue);
  ensureExactEnvironment(input.environment, input.trustDomain);
  const normalized = normalizeSource(input.sourceEnvelope);
  const lineage = sourceLineage(normalized.source, input.packageRecordId);

  if (
    (normalized.source.kind === 'release_published')
    !== (input.releaseDocumentObjectId !== null
      && input.releaseDocumentObjectId !== undefined)
  ) {
    throw persistenceError(
      'invalid_input',
      'Registry ReleaseDocument candidate must match a release publication source',
    );
  }

  const replay = await readExactPreparedRequest(
    transaction,
    input,
    normalized,
    lineage,
  );
  if (replay !== null) return replay;

  const authority = createDrizzleRegistryAvailabilityAuthorityPersistence(
    input.environment,
    publication,
  );
  if (normalized.source.kind === 'release_published') {
    const source = normalized.source;
    const current = await readReleasePackageProjection(
      transaction,
      {
        packageRecordId: source.package.packageRecordId,
        environment: input.environment,
      },
      publication,
    );
    if (current === null || current.availability !== 'available') {
      throw persistenceError(
        'state_conflict',
        'Registry release package authority is not currently available',
      );
    }
    const currentPackage = {
      packageRecordId: current.packageRecordId,
      packageId: current.packageId,
      type: current.type,
      publisher: current.publisher,
    };
    const normalizedTarget = migrateRegistryAvailablePackageV1ToCurrent(
      source.targetPackage,
    );
    const normalizedRelease = normalizedTarget.releases.find(
      ({ version }) => version === source.release.version,
    );
    if (normalizedRelease === undefined) {
      throw persistenceError(
        'data_integrity',
        'Registry release target does not contain its frozen release',
      );
    }
    const currentTarget = registryAvailablePackageSchemaV2.parse({
      packageId: current.packageId,
      type: current.type,
      availability: 'available',
      publisher: current.publisher,
      releases: [normalizedRelease, ...current.releases],
    });
    if (
      !canonicalEqual(source.package, currentPackage)
      || !canonicalEqual(
        source.publisherAuthority,
        current.publisherAuthority,
      )
      || !canonicalEqual(normalizedTarget, currentTarget)
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry release target does not match current publisher and package authority',
      );
    }
  }
  if (normalized.source.kind === 'publisher_profile_changed') {
    const current = await authority.readCurrentPublisherProfileTarget(
      transaction,
      normalized.source.publisherId,
    );
    if (
      current === null
      || current.sourceChangedAt !== input.sourceChangedAt
      || !canonicalEqual(current.source, normalized.source)
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry publisher profile source does not match current authority',
      );
    }
  }
  if (
    normalized.source.kind === 'package_withdrawn'
    || normalized.source.kind === 'package_restored'
  ) {
    const current = await authority.readCurrentPackageAvailabilityTarget(
      transaction,
      normalized.source.packageRecordId,
    );
    if (
      current.sourceChangedAt !== input.sourceChangedAt
      || !canonicalEqual(current.source, normalized.source)
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry package availability source does not match current authority',
      );
    }
  }
  if (
    normalized.source.kind === 'release_yanked'
    || normalized.source.kind === 'release_restored'
  ) {
    if (input.packageRecordId === undefined || input.packageRecordId === null) {
      throw persistenceError(
        'invalid_input',
        'Registry release availability source requires its package record',
      );
    }
    const current = await authority.readCurrentReleaseAvailabilityTarget(
      transaction,
      {
        packageRecordId: input.packageRecordId,
        releaseId: normalized.source.releaseId,
      },
    );
    if (
      current.sourceChangedAt !== input.sourceChangedAt
      || !canonicalEqual(current.source, normalized.source)
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry release availability source does not match current authority',
      );
    }
  }

  const packageFactsMatch = await lockRequestSourcePackages(
    transaction,
    normalized.source,
    lineage.packageRecordId,
    input.relatedPackageRecords,
  );

  // Producers enter through their owning package/profile locks first, then
  // serialize the durable enqueue with the same Registry writer lock used by
  // claims. A claim therefore cannot overtake an earlier uncommitted request.
  await acquireWriterLock(transaction, input.trustDomain);

  const lockedReplay = await readExactPreparedRequest(
    transaction,
    input,
    normalized,
    lineage,
  );
  if (lockedReplay !== null) return lockedReplay;
  if (!packageFactsMatch) {
    throw persistenceError(
      'state_conflict',
      'Registry request package facts do not match its frozen source',
    );
  }

  if (input.expectedHeadDescriptorHash !== undefined) {
    const [queuedBeforeMaintenance] = await transaction.select({
      requestId: workshopRegistryPublicationRequests.requestId,
    }).from(workshopRegistryPublicationRequests).where(and(
      eq(workshopRegistryPublicationRequests.environment, input.environment),
      eq(workshopRegistryPublicationRequests.trustDomain, input.trustDomain),
      inArray(workshopRegistryPublicationRequests.status, ['pending', 'running']),
    )).orderBy(
      asc(workshopRegistryPublicationRequests.queueOrdinal),
      asc(workshopRegistryPublicationRequests.requestId),
    ).limit(1).for('update');
    if (queuedBeforeMaintenance !== undefined) {
      throw persistenceError(
        'state_conflict',
        'Registry maintenance requires an empty serialized publication queue',
      );
    }
    const [maintenanceHead] = await transaction.select()
      .from(workshopRegistryHeads)
      .where(eq(workshopRegistryHeads.environment, input.environment))
      .limit(1)
      .for('update');
    if (
      input.expectedHeadDescriptorHash === null
        ? maintenanceHead !== undefined
        : maintenanceHead?.descriptorHash !== input.expectedHeadDescriptorHash
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry maintenance base changed before its request was prepared',
      );
    }
    if (
      normalized.source.kind === 'snapshot_renewal'
      && maintenanceHead !== undefined
    ) {
      const [maintenanceSnapshot] = await transaction.select({
        indexSha256: workshopRegistrySnapshots.indexSha256,
        indexByteLength: workshopRegistrySnapshots.indexByteLength,
        status: workshopRegistrySnapshots.status,
      }).from(workshopRegistrySnapshots).where(
        eq(workshopRegistrySnapshots.snapshotId, maintenanceHead.snapshotId),
      ).limit(1).for('share');
      if (
        maintenanceSnapshot?.status !== 'current'
        || maintenanceSnapshot.indexSha256 !== normalized.source.indexIdentity.sha256
        || maintenanceSnapshot.indexByteLength
          !== normalized.source.indexIdentity.byteLength
      ) {
        throw persistenceError(
          'state_conflict',
          'Registry renewal source does not match the current durable head',
        );
      }
    }
  }

  if (
    normalized.source.kind === 'release_yanked'
    || normalized.source.kind === 'release_restored'
  ) {
    const [release] = await transaction.select({
      packageRecordId: workshopPackageReleases.packageRecordId,
      packageId: workshopPackageReleases.packageId,
      version: workshopPackageReleases.version,
      yankedAt: workshopPackageReleases.yankedAt,
      availabilityRevision: workshopPackageReleases.availabilityRevision,
      availabilityUpdatedAt: workshopPackageReleases.availabilityUpdatedAt,
      artifactPathname: workshopPackageReleases.artifactPathname,
    }).from(workshopPackageReleases).where(and(
      eq(workshopPackageReleases.releaseId, normalized.source.releaseId),
      eq(workshopPackageReleases.packageRecordId, lineage.packageRecordId!),
    )).limit(1).for('share');
    if (
      release === undefined
      || release.packageId !== normalized.source.packageId
      || release.version !== normalized.source.version
      || release.availabilityRevision !== normalized.source.availabilityRevision
      || release.availabilityUpdatedAt.toISOString()
        !== new Date(input.sourceChangedAt).toISOString()
      || (normalized.source.kind === 'release_yanked') !== (release.yankedAt !== null)
      || (
        normalized.source.kind === 'release_restored'
        && normalized.source.artifactPathname !== release.artifactPathname
      )
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry release availability source does not match current release facts',
      );
    }
  }

  if (
    normalized.source.kind === 'package_withdrawn'
    || normalized.source.kind === 'package_restored'
  ) {
    const [pkg] = await transaction.select({
      packageId: workshopPackages.packageId,
      deletedAt: workshopPackages.deletedAt,
      availabilityRevision: workshopPackages.availabilityRevision,
      availabilityUpdatedAt: workshopPackages.availabilityUpdatedAt,
    }).from(workshopPackages).where(eq(
      workshopPackages.packageRecordId,
      normalized.source.packageRecordId,
    )).limit(1).for('share');
    const withdrawn = normalized.source.kind === 'package_withdrawn';
    if (
      pkg === undefined
      || pkg.packageId !== normalized.source.package.packageId
      || pkg.availabilityRevision !== normalized.source.availabilityRevision
      || pkg.availabilityUpdatedAt.toISOString()
        !== normalized.source.availabilityUpdatedAt
      || pkg.availabilityUpdatedAt.toISOString()
        !== new Date(input.sourceChangedAt).toISOString()
      || withdrawn !== (pkg.deletedAt !== null)
      || withdrawn !== (normalized.source.package.availability === 'withdrawn')
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry package availability source does not match current package facts',
      );
    }
  }

  const insertedRequests = await transaction.insert(workshopRegistryPublicationRequests)
    .values({
      requestId: input.requestId,
      environment: input.environment,
      trustDomain: input.trustDomain,
      kind: normalized.source.kind,
      idempotencyKey: input.idempotencyKey,
      packageRecordId: lineage.packageRecordId,
      releaseId: lineage.releaseId,
      releasePublicationId: lineage.releasePublicationId,
      plannedReleaseId: lineage.plannedReleaseId,
      sourceAvailabilityRevision: lineage.sourceAvailabilityRevision,
      sourceChangedAt: new Date(input.sourceChangedAt),
      sourceEnvelope: normalized.envelope,
      sourceHash: normalized.hash,
      // This INSERT executes only after acquireWriterLock above, so the
      // sequence value is the linearized queue order rather than transaction
      // start time.
      queueOrdinal: sql`nextval('workshop_registry_queue_ordinal_seq')`,
    })
    .onConflictDoNothing()
    .returning({ requestId: workshopRegistryPublicationRequests.requestId });

  const [requestRow] = await transaction.select()
    .from(workshopRegistryPublicationRequests)
    .where(and(
      eq(workshopRegistryPublicationRequests.environment, input.environment),
      eq(workshopRegistryPublicationRequests.idempotencyKey, input.idempotencyKey),
    ))
    .limit(1);
  if (requestRow === undefined) {
    throw persistenceError(
      'state_conflict',
      'Registry request candidate conflicts with another stored identity',
    );
  }
  const request = decodeRequestRow(requestRow);
  assertExactRequestReplay(request, {
    environment: input.environment,
    trustDomain: input.trustDomain,
    idempotencyKey: input.idempotencyKey,
    sourceChangedAt: input.sourceChangedAt,
    sourceEnvelope: normalized.envelope,
    sourceHash: normalized.hash,
    lineage,
  });

  let releaseDocumentObject: RegistryPublicationObjectRead | null = null;
  let objectChanged = false;
  if (normalized.source.kind === 'release_published') {
    const locator = normalized.source.release.releaseDocument;
    const insertedObjects = await transaction.insert(workshopRegistryObjects).values({
      objectId: input.releaseDocumentObjectId!,
      environment: input.environment,
      trustDomain: input.trustDomain,
      storeIdentity: storeIdentity(input.environment),
      kind: 'release_document',
      releasePublicationId: normalized.source.releasePublicationId,
      plannedReleaseId: normalized.source.plannedReleaseId,
      pathname: locator.pathname,
      canonicalSha256: locator.sha256,
      canonicalByteLength: locator.byteLength,
      representationSha256: locator.sha256,
      representationByteLength: locator.byteLength,
      mediaType: 'application/json',
      contentEncoding: null,
    }).onConflictDoNothing().returning({ objectId: workshopRegistryObjects.objectId });
    objectChanged = insertedObjects.length === 1;

    const [objectRow] = await transaction.select().from(workshopRegistryObjects)
      .where(and(
        eq(workshopRegistryObjects.environment, input.environment),
        eq(workshopRegistryObjects.plannedReleaseId, normalized.source.plannedReleaseId),
        eq(workshopRegistryObjects.kind, 'release_document'),
      ))
      .limit(1);
    if (objectRow === undefined) {
      throw persistenceError(
        'object_conflict',
        'Registry ReleaseDocument candidate conflicts with another stored identity',
      );
    }
    releaseDocumentObject = decodeObjectRow(objectRow);
    assertExactReleaseDocument(
      releaseDocumentObject,
      normalized.source,
      input.environment,
    );
  }

  return Object.freeze({
    changed: insertedRequests.length === 1 || objectChanged,
    request,
    releaseDocumentObject,
  });
}

async function claimNextRequest(
  transaction: WorkshopDatabaseTransaction,
  inputValue: ClaimRegistryPublicationRequestInput,
): Promise<ClaimRegistryPublicationRequestResult> {
  const input = parseInput(claimInputSchema, inputValue);
  ensureExactEnvironment(input.environment, input.trustDomain);
  await acquireWriterLock(transaction, input.trustDomain);

  const [running] = await transaction.select()
    .from(workshopRegistryPublicationRequests)
    .where(and(
      eq(workshopRegistryPublicationRequests.environment, input.environment),
      eq(workshopRegistryPublicationRequests.trustDomain, input.trustDomain),
      eq(workshopRegistryPublicationRequests.status, 'running'),
    ))
    .limit(1)
    .for('update');

  if (running !== undefined) {
    const [expired] = await transaction.select({
      expired: sql<boolean>`${running.leaseExpiresAt} <= statement_timestamp()`,
    }).from(workshopRegistryPublicationRequests).where(
      eq(workshopRegistryPublicationRequests.requestId, running.requestId),
    ).limit(1);
    const sameExpectedRequest = input.claimScope === 'metadata'
      || input.expectedRequestId === running.requestId;
    const sameClaim = running.claimToken === input.claimToken
      && running.claimedBy === input.claimedBy;
    const releaseWorkflowOwnsHead = input.claimScope === 'metadata'
      && running.kind === 'release_published';
    if (
      input.claimScope === 'release'
      && !sameExpectedRequest
      && running.kind === 'release_published'
    ) {
      const expectedRow = await readRequestRow(
        transaction,
        input.expectedRequestId,
        true,
      );
      if (
        expectedRow !== null
        && expectedRow.kind === 'release_published'
        && (
          expectedRow.status === 'pending'
          || expectedRow.status === 'running'
        )
        && expectedRow.releasePublicationId !== null
        && expectedRow.releasePublicationId === running.releasePublicationId
      ) {
        return Object.freeze({
          status: 'reconciliation_required',
          requestId: running.requestId,
          expectedRequestId: input.expectedRequestId,
          kind: 'release_published',
          requestStatus: 'running',
          leaseExpiresAt: running.leaseExpiresAt!.toISOString(),
        });
      }
    }
    if (!sameExpectedRequest || releaseWorkflowOwnsHead) {
      return Object.freeze({
        status: 'busy',
        requestId: running.requestId,
        kind: running.kind,
        requestStatus: 'running',
        leaseExpiresAt: running.leaseExpiresAt!.toISOString(),
      });
    }
    if (sameClaim) {
      const [resumed] = await transaction.update(workshopRegistryPublicationRequests)
        .set({
          leaseExpiresAt: sql`greatest(
            statement_timestamp(),
            ${workshopRegistryPublicationRequests.leaseExpiresAt}
          ) + (${input.leaseSeconds} * interval '1 second')`,
          updatedAt: nextUpdatedAt,
        })
        .where(and(
          eq(workshopRegistryPublicationRequests.requestId, running.requestId),
          eq(workshopRegistryPublicationRequests.status, 'running'),
          eq(workshopRegistryPublicationRequests.claimToken, input.claimToken),
        ))
        .returning();
      if (resumed === undefined) {
        throw persistenceError('fence_lost', 'Registry publication resume lost its fence');
      }
      return Object.freeze({
        status: 'claimed',
        claim: Object.freeze({
          recovery: 'resumed',
          request: asClaimedRequest(decodeRequestRow(resumed)),
        }),
      });
    }
    if (!expired?.expired) {
      return Object.freeze({
        status: 'busy',
        requestId: running.requestId,
        kind: running.kind,
        requestStatus: 'running',
        leaseExpiresAt: running.leaseExpiresAt!.toISOString(),
      });
    }
    const [takenOver] = await transaction.update(workshopRegistryPublicationRequests)
      .set({
        attemptCount: sql`${workshopRegistryPublicationRequests.attemptCount} + 1`,
        claimToken: input.claimToken,
        claimedBy: input.claimedBy,
        leaseExpiresAt: sql`statement_timestamp()
          + (${input.leaseSeconds} * interval '1 second')`,
        updatedAt: nextUpdatedAt,
      })
      .where(and(
        eq(workshopRegistryPublicationRequests.requestId, running.requestId),
        eq(workshopRegistryPublicationRequests.status, 'running'),
        lte(
          workshopRegistryPublicationRequests.leaseExpiresAt,
          sql`statement_timestamp()`,
        ),
      ))
      .returning();
    if (takenOver === undefined) {
      throw persistenceError('fence_lost', 'Registry publication takeover lost its fence');
    }
    const request = asClaimedRequest(decodeRequestRow(takenOver));
    return Object.freeze({
      status: 'claimed',
      claim: Object.freeze({ recovery: 'taken_over', request }),
    });
  }

  // Failed and succeeded requests are terminal queue history. A retry is a
  // new durable request with its own idempotency key; terminal history must
  // never become a poison pill that starves a later incarnation or mutation.
  const [pending] = await transaction.select()
    .from(workshopRegistryPublicationRequests)
    .where(and(
      eq(workshopRegistryPublicationRequests.environment, input.environment),
      eq(workshopRegistryPublicationRequests.trustDomain, input.trustDomain),
      eq(workshopRegistryPublicationRequests.status, 'pending'),
    ))
    .orderBy(
      asc(workshopRegistryPublicationRequests.queueOrdinal),
      asc(workshopRegistryPublicationRequests.requestId),
    )
    .limit(1)
    .for('update');
  if (pending === undefined) return Object.freeze({ status: 'empty' });
  if (
    input.claimScope === 'release'
    && input.expectedRequestId !== pending.requestId
    && pending.kind === 'release_published'
  ) {
    const expectedRow = await readRequestRow(
      transaction,
      input.expectedRequestId,
      true,
    );
    if (
      expectedRow !== null
      && expectedRow.kind === 'release_published'
      && (
        expectedRow.status === 'pending'
        || expectedRow.status === 'running'
      )
      && expectedRow.releasePublicationId !== null
      && expectedRow.releasePublicationId === pending.releasePublicationId
    ) {
      return Object.freeze({
        status: 'reconciliation_required',
        requestId: pending.requestId,
        expectedRequestId: input.expectedRequestId,
        kind: 'release_published',
        requestStatus: 'pending',
        leaseExpiresAt: null,
      });
    }
  }
  if (
    (
      input.claimScope === 'release'
      && input.expectedRequestId !== pending.requestId
    )
    || (
      input.claimScope === 'metadata'
      && pending.kind === 'release_published'
    )
  ) {
    return Object.freeze({
      status: 'busy',
      requestId: pending.requestId,
      kind: pending.kind,
      requestStatus: 'pending',
      leaseExpiresAt: null,
    });
  }

  const [claimed] = await transaction.update(workshopRegistryPublicationRequests)
    .set({
      status: 'running',
      allocatedGeneration: sql`nextval('workshop_registry_generation_seq')`,
      attemptCount: sql`${workshopRegistryPublicationRequests.attemptCount} + 1`,
      claimToken: input.claimToken,
      claimedBy: input.claimedBy,
      leaseExpiresAt: sql`statement_timestamp()
        + (${input.leaseSeconds} * interval '1 second')`,
      updatedAt: nextUpdatedAt,
    })
    .where(and(
      eq(workshopRegistryPublicationRequests.requestId, pending.requestId),
      eq(workshopRegistryPublicationRequests.status, 'pending'),
    ))
    .returning();
  if (claimed === undefined) {
    throw persistenceError('state_conflict', 'Registry FIFO claim was lost');
  }
  const request = asClaimedRequest(decodeRequestRow(claimed));
  return Object.freeze({
    status: 'claimed',
    claim: Object.freeze({ recovery: 'new', request }),
  });
}

async function renewClaim(
  transaction: WorkshopDatabaseTransaction,
  inputValue: Readonly<RegistryPublicationFence & {
    claimedBy: string;
    leaseSeconds: number;
  }>,
): Promise<RegistryPublicationRequestRead> {
  const input = parseInput(renewInputSchema, inputValue);
  const row = await readRequestRow(transaction, input.requestId, true);
  if (
    row === null
    || row.status !== 'running'
    || row.claimToken !== input.claimToken
    || row.claimedBy !== input.claimedBy
  ) {
    throw persistenceError('fence_lost', 'Registry publication claim cannot be renewed');
  }
  const [renewed] = await transaction.update(workshopRegistryPublicationRequests)
    .set({
      leaseExpiresAt: sql`greatest(
        statement_timestamp(),
        ${workshopRegistryPublicationRequests.leaseExpiresAt}
      ) + (${input.leaseSeconds} * interval '1 second')`,
      updatedAt: nextUpdatedAt,
    })
    .where(and(
      eq(workshopRegistryPublicationRequests.requestId, input.requestId),
      eq(workshopRegistryPublicationRequests.status, 'running'),
      eq(workshopRegistryPublicationRequests.claimToken, input.claimToken),
    ))
    .returning();
  if (renewed === undefined) {
    throw persistenceError('fence_lost', 'Registry publication claim renewal lost its fence');
  }
  return decodeRequestRow(renewed);
}

async function planIndexSnapshot(
  transaction: WorkshopDatabaseTransaction,
  inputValue: PlanRegistryIndexSnapshotInput,
): Promise<PlanRegistryIndexSnapshotResult> {
  const input = parseInput(planInputSchema, inputValue);
  const observedRequestRow = await readRequestRow(
    transaction,
    input.fence.requestId,
  );
  if (observedRequestRow === null) {
    throw persistenceError('not_found', 'Registry publication request was not found');
  }
  const observedRequest = decodeRequestRow(observedRequestRow);
  await acquireWriterLock(transaction, observedRequest.trustDomain);
  const requestRow = await requireLiveFence(transaction, input.fence);
  const request = decodeRequestRow(requestRow);
  if (request.trustDomain !== observedRequest.trustDomain) {
    throw persistenceError('data_integrity', 'Registry request trust domain changed');
  }

  const existingSnapshotRow = await readSnapshotByRequestRow(
    transaction,
    request.requestId,
    true,
  );
  if (existingSnapshotRow !== null) {
    const snapshot = decodeSnapshotRow(existingSnapshotRow);
    const objectRow = await readObjectRow(transaction, snapshot.indexObjectId, true);
    if (objectRow === null) {
      throw persistenceError('data_integrity', 'Registry snapshot Index object is missing');
    }
    const indexObject = decodeObjectRow(objectRow);
    const pathname = `workshop-static/registry/v1/indexes/${input.indexSha256}.json`;
    assertExactIndexObject(indexObject, {
      environment: request.environment,
      pathname,
      sha256: input.indexSha256,
      byteLength: input.indexByteLength,
    });
    if (
      snapshot.environment !== request.environment
      || snapshot.trustDomain !== request.trustDomain
      || snapshot.generation !== request.allocatedGeneration
      || snapshot.sourceHash !== request.sourceHash
      || snapshot.indexObjectId !== indexObject.objectId
      || snapshot.indexPathname !== pathname
      || snapshot.indexSha256 !== input.indexSha256
      || snapshot.indexByteLength !== input.indexByteLength
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry request already owns a different snapshot plan',
      );
    }
    const headRow = await readHeadRow(transaction, request.environment, true);
    return Object.freeze({
      changed: false,
      request,
      head: headRow === null ? null : decodeHeadRow(headRow),
      indexObject,
      snapshot,
    });
  }

  if (request.allocatedGeneration === null) {
    throw persistenceError('data_integrity', 'Running Registry request has no generation');
  }
  const headRow = await readHeadRow(transaction, request.environment, true);
  const head = headRow === null ? null : decodeHeadRow(headRow);
  const pathname = `workshop-static/registry/v1/indexes/${input.indexSha256}.json`;

  const insertedObjects = await transaction.insert(workshopRegistryObjects).values({
    objectId: input.indexObjectId,
    environment: request.environment,
    trustDomain: request.trustDomain,
    storeIdentity: storeIdentity(request.environment),
    kind: 'index',
    releasePublicationId: null,
    plannedReleaseId: null,
    pathname,
    canonicalSha256: input.indexSha256,
    canonicalByteLength: input.indexByteLength,
    representationSha256: input.indexSha256,
    representationByteLength: input.indexByteLength,
    mediaType: 'application/json',
    contentEncoding: null,
  }).onConflictDoNothing().returning({ objectId: workshopRegistryObjects.objectId });

  const [indexObjectRow] = await transaction.select().from(workshopRegistryObjects)
    .where(and(
      eq(workshopRegistryObjects.environment, request.environment),
      eq(workshopRegistryObjects.kind, 'index'),
      eq(workshopRegistryObjects.canonicalSha256, input.indexSha256),
    ))
    .limit(1)
    .for('update');
  if (indexObjectRow === undefined) {
    throw persistenceError('object_conflict', 'Registry Index candidate conflicts');
  }
  const indexObject = decodeObjectRow(indexObjectRow);
  assertExactIndexObject(indexObject, {
    environment: request.environment,
    pathname,
    sha256: input.indexSha256,
    byteLength: input.indexByteLength,
  });

  const insertedSnapshots = await transaction.insert(workshopRegistrySnapshots).values({
    snapshotId: input.snapshotId,
    requestId: request.requestId,
    previousSnapshotId: head?.snapshotId ?? null,
    environment: request.environment,
    trustDomain: request.trustDomain,
    generation: BigInt(request.allocatedGeneration),
    sourceHash: request.sourceHash,
    indexObjectId: indexObject.objectId,
    indexPathname: pathname,
    indexSha256: input.indexSha256,
    indexByteLength: input.indexByteLength,
    expectedCurrentEtag: head?.currentEtag ?? null,
    expectedHeadRevision: head?.revision ?? null,
  }).onConflictDoNothing().returning({ snapshotId: workshopRegistrySnapshots.snapshotId });

  const snapshotRow = await readSnapshotByRequestRow(
    transaction,
    request.requestId,
    true,
  );
  if (snapshotRow === null) {
    throw persistenceError('state_conflict', 'Registry snapshot candidate conflicts');
  }
  const snapshot = decodeSnapshotRow(snapshotRow);
  if (
    snapshot.previousSnapshotId !== (head?.snapshotId ?? null)
    || snapshot.expectedCurrentEtag !== (head?.currentEtag ?? null)
    || snapshot.expectedHeadRevision !== (head?.revision ?? null)
    || snapshot.indexObjectId !== indexObject.objectId
    || snapshot.generation !== request.allocatedGeneration
    || snapshot.sourceHash !== request.sourceHash
  ) {
    throw persistenceError('state_conflict', 'Registry snapshot plan lost its head lineage');
  }

  return Object.freeze({
    changed: insertedObjects.length === 1 || insertedSnapshots.length === 1,
    request,
    head,
    indexObject,
    snapshot,
  });
}

async function requireFencedObject(
  transaction: WorkshopDatabaseTransaction,
  fence: RegistryPublicationFence,
  objectId: string,
): Promise<ObjectRow> {
  const requestRow = await requireLiveFence(transaction, fence);
  const objectRow = await readObjectRow(transaction, objectId, true);
  if (objectRow === null) {
    throw persistenceError('not_found', 'Registry publication object was not found');
  }
  if (objectRow.kind === 'release_document') {
    if (
      requestRow.kind !== 'release_published'
      || requestRow.releasePublicationId !== objectRow.releasePublicationId
      || requestRow.plannedReleaseId !== objectRow.plannedReleaseId
    ) {
      throw persistenceError('fence_lost', 'Registry object is outside the request fence');
    }
  } else {
    const snapshot = await readSnapshotByRequestRow(transaction, requestRow.requestId, true);
    if (snapshot?.indexObjectId !== objectRow.objectId) {
      throw persistenceError('fence_lost', 'Registry object is outside the request fence');
    }
  }
  return objectRow;
}

async function recordObjectWritten(
  transaction: WorkshopDatabaseTransaction,
  inputValue: RecordRegistryObjectWrittenInput,
): Promise<RegistryPublicationObjectRead> {
  const input = parseInput(writtenInputSchema, inputValue);
  const objectRow = await requireFencedObject(
    transaction,
    input.fence,
    input.objectId,
  );
  const object = decodeObjectRow(objectRow);
  if (object.status !== 'planned') {
    if (object.url === input.url && object.etag === input.etag) return object;
    throw persistenceError(
      'object_conflict',
      'Registry object was written with a different provider identity',
    );
  }

  const [written] = await transaction.update(workshopRegistryObjects).set({
    status: 'written',
    url: input.url,
    etag: input.etag,
    writtenAt: sql`statement_timestamp()`,
    updatedAt: nextObjectUpdatedAt,
  }).where(and(
    eq(workshopRegistryObjects.objectId, input.objectId),
    eq(workshopRegistryObjects.status, 'planned'),
  )).returning();
  if (written === undefined) {
    throw persistenceError('object_conflict', 'Registry object write lost its state');
  }
  return decodeObjectRow(written);
}

async function recordObjectVerified(
  transaction: WorkshopDatabaseTransaction,
  inputValue: RecordRegistryObjectVerifiedInput,
): Promise<RegistryPublicationObjectRead> {
  const input = parseInput(verifiedInputSchema, inputValue);
  const objectRow = await requireFencedObject(
    transaction,
    input.fence,
    input.objectId,
  );
  const object = decodeObjectRow(objectRow);
  if (object.status === 'verified') return object;
  if (object.status !== 'written') {
    throw persistenceError(
      'state_conflict',
      'Registry object must be written before verification',
    );
  }

  const [verified] = await transaction.update(workshopRegistryObjects).set({
    status: 'verified',
    verifiedAt: sql`statement_timestamp()`,
    updatedAt: nextObjectUpdatedAt,
  }).where(and(
    eq(workshopRegistryObjects.objectId, input.objectId),
    eq(workshopRegistryObjects.status, 'written'),
  )).returning();
  if (verified === undefined) {
    throw persistenceError('object_conflict', 'Registry object verification lost its state');
  }
  return decodeObjectRow(verified);
}

function normalizeDescriptor(input: unknown): Readonly<{
  descriptor: ReturnType<typeof decodeRegistrySnapshotDescriptorWire>;
  hash: string;
}> {
  try {
    const descriptor = decodeRegistrySnapshotDescriptorWire(input);
    const canonical = encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      descriptor,
    ).canonicalJson;
    return Object.freeze({
      descriptor,
      hash: createHash('sha256').update(canonical, 'utf8').digest('hex'),
    });
  } catch (error) {
    throw persistenceError(
      'invalid_input',
      'Registry snapshot descriptor is invalid',
      error,
    );
  }
}

async function recordSnapshotReady(
  transaction: WorkshopDatabaseTransaction,
  inputValue: RecordRegistrySnapshotReadyInput,
): Promise<RegistryPublicationSnapshotRead> {
  const input = parseInput(snapshotReadyInputSchema, inputValue);
  const requestRow = await requireLiveFence(transaction, input.fence);
  const snapshotRow = await readSnapshotRow(transaction, input.snapshotId, true);
  if (snapshotRow === null || snapshotRow.requestId !== requestRow.requestId) {
    throw persistenceError('not_found', 'Registry request snapshot was not found');
  }
  const descriptor = normalizeDescriptor(input.descriptorEnvelope);
  if (
    descriptor.descriptor.trustDomain !== requestRow.trustDomain
    || descriptor.descriptor.generation !== requestRow.allocatedGeneration?.toString()
    || descriptor.descriptor.indexPath !== snapshotRow.indexPathname
    || descriptor.descriptor.indexSha256 !== snapshotRow.indexSha256
    || descriptor.descriptor.indexByteLength !== snapshotRow.indexByteLength
  ) {
    throw persistenceError(
      'state_conflict',
      'Registry descriptor does not match its frozen snapshot plan',
    );
  }
  const indexObjectRow = await readObjectRow(
    transaction,
    snapshotRow.indexObjectId,
    true,
  );
  if (indexObjectRow?.status !== 'verified') {
    throw persistenceError(
      'state_conflict',
      'Registry snapshot requires a verified Index object',
    );
  }
  if (requestRow.kind === 'release_published') {
    if (requestRow.plannedReleaseId === null) {
      throw persistenceError(
        'data_integrity',
        'Registry release request has no planned release identity',
      );
    }
    const [document] = await transaction.select().from(workshopRegistryObjects)
      .where(and(
        eq(workshopRegistryObjects.environment, requestRow.environment),
        eq(workshopRegistryObjects.kind, 'release_document'),
        eq(workshopRegistryObjects.plannedReleaseId, requestRow.plannedReleaseId),
      ))
      .limit(1)
      .for('share');
    if (document?.status !== 'verified') {
      throw persistenceError(
        'state_conflict',
        'Registry release snapshot requires a verified ReleaseDocument',
      );
    }
  }

  if (snapshotRow.status !== 'building') {
    const snapshot = decodeSnapshotRow(snapshotRow);
    if (
      snapshot.status !== 'failed'
      && snapshot.descriptorHash === descriptor.hash
      && snapshot.descriptor !== null
      && canonicalEqual(snapshot.descriptor, descriptor.descriptor)
    ) {
      return snapshot;
    }
    throw persistenceError(
      'state_conflict',
      'Registry snapshot is already sealed with different facts',
    );
  }

  const [ready] = await transaction.update(workshopRegistrySnapshots).set({
    status: 'ready',
    descriptorEnvelope: descriptor.descriptor,
    descriptorHash: descriptor.hash,
    signatureAlgorithm: descriptor.descriptor.signature.algorithm,
    signingKeyId: descriptor.descriptor.signature.keyId,
    descriptorCreatedAt: new Date(descriptor.descriptor.createdAt),
    descriptorExpiresAt: new Date(descriptor.descriptor.expiresAt),
    objectsVerifiedAt: sql`statement_timestamp()`,
    updatedAt: nextSnapshotUpdatedAt,
  }).where(and(
    eq(workshopRegistrySnapshots.snapshotId, input.snapshotId),
    eq(workshopRegistrySnapshots.status, 'building'),
  )).returning();
  if (ready === undefined) {
    throw persistenceError('state_conflict', 'Registry snapshot seal lost its state');
  }
  return decodeSnapshotRow(ready);
}

async function recordPreCasFailure(
  transaction: WorkshopDatabaseTransaction,
  inputValue: RecordRegistryPreCasFailureInput,
): Promise<Readonly<{ changed: boolean }>> {
  const input = parseInput(failureInputSchema, inputValue);
  const failure = normalizeFailure(input.failureEnvelope);
  const requestRow = await readRequestRow(transaction, input.requestId, true);
  if (requestRow === null) {
    throw persistenceError('not_found', 'Registry publication request was not found');
  }
  if (requestRow.status === 'failed') {
    const request = decodeRequestRow(requestRow);
    if (
      request.failure?.hash === failure.hash
      && canonicalEqual(request.failure.envelope, failure.envelope)
    ) {
      return Object.freeze({ changed: false });
    }
    throw persistenceError(
      'state_conflict',
      'Registry request already failed with a different reason',
    );
  }
  const request = await requireLiveFence(transaction, {
    requestId: input.requestId,
    claimToken: input.claimToken,
  });
  const snapshotRow = await readSnapshotByRequestRow(transaction, request.requestId, true);
  if (
    snapshotRow?.status === 'ready'
    || snapshotRow?.status === 'current'
    || snapshotRow?.status === 'superseded'
  ) {
    throw persistenceError(
      'post_cas_reconciliation_required',
      'Registry current pointer may switch; reconcile instead of failing',
    );
  }
  if (snapshotRow !== null && snapshotRow.status !== 'failed') {
    await transaction.update(workshopRegistrySnapshots).set({
      status: 'failed',
      failedAt: sql`statement_timestamp()`,
      failureEnvelope: failure.envelope,
      failureHash: failure.hash,
      updatedAt: nextSnapshotUpdatedAt,
    }).where(and(
      eq(workshopRegistrySnapshots.snapshotId, snapshotRow.snapshotId),
      eq(workshopRegistrySnapshots.status, snapshotRow.status),
    ));
  }

  const [failed] = await transaction.update(workshopRegistryPublicationRequests).set({
    status: 'failed',
    claimToken: null,
    claimedBy: null,
    leaseExpiresAt: null,
    failureEnvelope: failure.envelope,
    failureHash: failure.hash,
    completedAt: sql`statement_timestamp()`,
    updatedAt: nextUpdatedAt,
  }).where(and(
    eq(workshopRegistryPublicationRequests.requestId, request.requestId),
    eq(workshopRegistryPublicationRequests.status, 'running'),
    eq(workshopRegistryPublicationRequests.claimToken, input.claimToken),
  )).returning({ requestId: workshopRegistryPublicationRequests.requestId });
  if (failed === undefined) {
    throw persistenceError('fence_lost', 'Registry failure recording lost its fence');
  }
  return Object.freeze({ changed: true });
}

type ReconciliationReadIdentity =
  | Readonly<{ kind: 'fenced'; fence: RegistryPublicationFence }>
  | Readonly<{ kind: 'finalized'; requestId: string }>;

async function readReconciliationState(
  transaction: WorkshopDatabaseTransaction,
  identity: ReconciliationReadIdentity,
): Promise<RegistryPostCasReconciliationState> {
  const fence = identity.kind === 'fenced'
    ? parseInput(fenceSchema, identity.fence)
    : null;
  const requestId = identity.kind === 'fenced'
    ? fence!.requestId
    : parseInput(requestIdSchema, identity.requestId);
  const observedRequest = await readRequestRow(transaction, requestId);
  if (observedRequest === null) {
    throw persistenceError('not_found', 'Registry publication request was not found');
  }
  const observed = decodeRequestRow(observedRequest);
  await acquireWriterLock(transaction, observed.trustDomain);
  const initialRequest = await readRequestRow(transaction, requestId, true);
  if (initialRequest === null) {
    throw persistenceError('data_integrity', 'Registry request disappeared while locked');
  }
  const initial = decodeRequestRow(initialRequest);
  if (initial.trustDomain !== observed.trustDomain) {
    throw persistenceError('data_integrity', 'Registry request trust domain changed');
  }

  let state: RegistryPostCasReconciliationState['state'];
  if (initial.status === 'running') {
    if (fence === null) {
      throw persistenceError(
        'state_conflict',
        'Registry request is not finalized',
      );
    }
    await requireLiveFence(transaction, fence);
    state = 'ready_for_finalize';
  } else if (initial.status === 'succeeded') {
    state = 'already_finalized';
  } else {
    throw persistenceError(
      'state_conflict',
      'Registry request is not reconcilable after pointer publication',
    );
  }

  const snapshotRow = await readSnapshotByRequestRow(
    transaction,
    initial.requestId,
    true,
  );
  if (snapshotRow === null) {
    throw persistenceError('data_integrity', 'Registry request snapshot is missing');
  }
  const snapshot = decodeSnapshotRow(snapshotRow);
  if (
    (state === 'ready_for_finalize' && snapshot.status !== 'ready')
    || (
      state === 'already_finalized'
      && snapshot.status !== 'current'
      && snapshot.status !== 'superseded'
    )
  ) {
    throw persistenceError(
      'state_conflict',
      'Registry snapshot state does not match its reconciliation phase',
    );
  }

  const headRow = await readHeadRow(transaction, initial.environment, true);
  const head = headRow === null ? null : decodeHeadRow(headRow);
  if (state === 'ready_for_finalize') {
    if (
      (snapshot.previousSnapshotId === null && head !== null)
      || (snapshot.previousSnapshotId !== null
        && (
          head?.snapshotId !== snapshot.previousSnapshotId
          || head.currentEtag !== snapshot.expectedCurrentEtag
          || head.revision !== snapshot.expectedHeadRevision
        ))
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry head no longer matches the snapshot CAS lineage',
      );
    }
  } else if (
    snapshot.status === 'current'
    && head?.snapshotId !== snapshot.snapshotId
  ) {
    throw persistenceError(
      'data_integrity',
      'Finalized Registry snapshot is not the current head',
    );
  }

  const previousRow = snapshot.previousSnapshotId === null
    ? null
    : await readSnapshotRow(transaction, snapshot.previousSnapshotId, true);
  if (snapshot.previousSnapshotId !== null && previousRow === null) {
    throw persistenceError('data_integrity', 'Registry previous snapshot is missing');
  }
  const indexObjectRow = await readObjectRow(
    transaction,
    snapshot.indexObjectId,
    true,
  );
  if (indexObjectRow === null || indexObjectRow.status !== 'verified') {
    throw persistenceError('data_integrity', 'Registry verified Index object is missing');
  }
  const indexObject = decodeObjectRow(indexObjectRow);
  assertExactIndexObject(indexObject, {
    environment: snapshot.environment,
    pathname: snapshot.indexPathname,
    sha256: snapshot.indexSha256,
    byteLength: snapshot.indexByteLength,
  });

  let releaseDocumentObject: RegistryPublicationObjectRead | null = null;
  if (initial.kind === 'release_published') {
    if (
      initial.source.kind !== 'release_published'
      || initial.plannedReleaseId === null
      || initial.plannedReleaseId !== initial.source.plannedReleaseId
      || initial.releasePublicationId !== initial.source.releasePublicationId
    ) {
      throw persistenceError(
        'data_integrity',
        'Registry release request has invalid frozen lineage',
      );
    }
    const [documentRow] = await transaction.select().from(workshopRegistryObjects)
      .where(and(
        eq(workshopRegistryObjects.environment, initial.environment),
        eq(workshopRegistryObjects.kind, 'release_document'),
        eq(workshopRegistryObjects.plannedReleaseId, initial.plannedReleaseId),
      ))
      .limit(1)
      .for('update');
    if (documentRow === undefined || documentRow.status !== 'verified') {
      throw persistenceError(
        'data_integrity',
        'Registry verified ReleaseDocument is missing',
      );
    }
    releaseDocumentObject = decodeObjectRow(documentRow);
    assertExactReleaseDocument(
      releaseDocumentObject,
      initial.source,
      initial.environment,
    );
  }

  return Object.freeze({
    state,
    request: initial,
    snapshot,
    expectedPreviousSnapshot: previousRow === null
      ? null
      : decodeSnapshotRow(previousRow),
    head,
    indexObject,
    releaseDocumentObject,
  });
}

async function readPostCasReconciliationState(
  transaction: WorkshopDatabaseTransaction,
  fence: RegistryPublicationFence,
): Promise<RegistryPostCasReconciliationState> {
  return readReconciliationState(transaction, { kind: 'fenced', fence });
}

async function readFinalizedPostCasReconciliationState(
  transaction: WorkshopDatabaseTransaction,
  requestId: string,
): Promise<RegistryPostCasReconciliationState & Readonly<{
  state: 'already_finalized';
}>> {
  const state = await readReconciliationState(transaction, {
    kind: 'finalized',
    requestId,
  });
  if (state.state !== 'already_finalized') {
    throw persistenceError('state_conflict', 'Registry request is not finalized');
  }
  return Object.freeze({ ...state, state: 'already_finalized' as const });
}

function assertExactReleaseVisibility(
  row: RegistryStateRow,
  state: RegistryPostCasReconciliationState,
): void {
  const request = state.request;
  const document = state.releaseDocumentObject;
  if (
    request.kind !== 'release_published'
    || request.packageRecordId === null
    || request.plannedReleaseId === null
    || document === null
    || row.releaseId !== request.plannedReleaseId
    || row.packageRecordId !== request.packageRecordId
    || row.releaseDocumentObjectId !== document.objectId
    || row.firstVisibleSnapshotId !== state.snapshot.snapshotId
    || row.firstVisibleGeneration?.toString() !== state.snapshot.generation
    || row.firstVisibleAt === null
  ) {
    throw persistenceError(
      'data_integrity',
      'Registry PackageRelease visibility does not match its publication facts',
    );
  }
}

async function requireExactReleaseVisibility(
  transaction: WorkshopDatabaseTransaction,
  state: RegistryPostCasReconciliationState,
): Promise<void> {
  if (state.request.kind !== 'release_published') return;
  const releaseId = state.request.plannedReleaseId;
  if (releaseId === null) {
    throw persistenceError('data_integrity', 'Registry release request has no release identity');
  }
  const [row] = await transaction.select()
    .from(workshopPackageReleaseRegistryStates)
    .where(eq(workshopPackageReleaseRegistryStates.releaseId, releaseId))
    .limit(1)
    .for('update');
  if (row === undefined) {
    throw persistenceError(
      'data_integrity',
      'Registry PackageRelease visibility is missing after finalization',
    );
  }
  assertExactReleaseVisibility(row, state);
}

async function finalizePostCas(
  transaction: WorkshopDatabaseTransaction,
  inputValue: FinalizeRegistryPostCasInput,
): Promise<FinalizeRegistryPostCasResult> {
  const input = parseInput(finalizePostCasInputSchema, inputValue);
  const state = await readPostCasReconciliationState(transaction, input.fence);
  if (state.snapshot.snapshotId !== input.snapshotId) {
    throw persistenceError(
      'state_conflict',
      'Registry CAS result does not identify the request snapshot',
    );
  }

  if (state.state === 'already_finalized') {
    if (
      state.snapshot.currentEtag !== input.currentEtag
      || state.head?.currentEtag !== input.currentEtag
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry request was finalized with a different pointer identity',
      );
    }
    await requireExactReleaseVisibility(transaction, state);
    return Object.freeze({
      changed: false,
      generation: state.snapshot.generation,
    });
  }

  const snapshot = state.snapshot;
  if (snapshot.descriptorHash === null) {
    throw persistenceError('data_integrity', 'Ready Registry snapshot has no descriptor hash');
  }

  if (state.expectedPreviousSnapshot !== null) {
    const previousCurrentEtag = state.expectedPreviousSnapshot.currentEtag;
    if (previousCurrentEtag === null) {
      throw persistenceError(
        'data_integrity',
        'Registry previous current snapshot has no pointer identity',
      );
    }
    const [superseded] = await transaction.update(workshopRegistrySnapshots).set({
      status: 'superseded',
      supersededAt: sql`statement_timestamp()`,
      updatedAt: nextSnapshotUpdatedAt,
    }).where(and(
      eq(
        workshopRegistrySnapshots.snapshotId,
        state.expectedPreviousSnapshot.snapshotId,
      ),
      eq(workshopRegistrySnapshots.status, 'current'),
      eq(
        workshopRegistrySnapshots.currentEtag,
        previousCurrentEtag,
      ),
    )).returning({ snapshotId: workshopRegistrySnapshots.snapshotId });
    if (superseded === undefined) {
      throw persistenceError(
        'state_conflict',
        'Registry previous snapshot supersession lost its CAS lineage',
      );
    }
  }

  const [current] = await transaction.update(workshopRegistrySnapshots).set({
    status: 'current',
    currentEtag: input.currentEtag,
    pointerSwitchedAt: sql`statement_timestamp()`,
    publishedAt: sql`statement_timestamp()`,
    updatedAt: nextSnapshotUpdatedAt,
  }).where(and(
    eq(workshopRegistrySnapshots.snapshotId, snapshot.snapshotId),
    eq(workshopRegistrySnapshots.status, 'ready'),
  )).returning();
  if (current === undefined) {
    throw persistenceError('state_conflict', 'Registry current snapshot transition was lost');
  }
  const currentSnapshot = decodeSnapshotRow(current);
  const descriptorHash = currentSnapshot.descriptorHash;
  if (descriptorHash === null) {
    throw persistenceError(
      'data_integrity',
      'Current Registry snapshot has no descriptor hash',
    );
  }

  if (state.head === null) {
    const [head] = await transaction.insert(workshopRegistryHeads).values({
      trustDomain: currentSnapshot.trustDomain,
      environment: currentSnapshot.environment,
      snapshotId: currentSnapshot.snapshotId,
      generation: BigInt(currentSnapshot.generation),
      indexPathname: currentSnapshot.indexPathname,
      indexSha256: currentSnapshot.indexSha256,
      descriptorHash,
      currentEtag: input.currentEtag,
      revision: 0,
    }).returning({ snapshotId: workshopRegistryHeads.snapshotId });
    if (head === undefined) {
      throw persistenceError('state_conflict', 'Registry bootstrap head was not created');
    }
  } else {
    const [head] = await transaction.update(workshopRegistryHeads).set({
      snapshotId: currentSnapshot.snapshotId,
      generation: BigInt(currentSnapshot.generation),
      indexPathname: currentSnapshot.indexPathname,
      indexSha256: currentSnapshot.indexSha256,
      descriptorHash,
      currentEtag: input.currentEtag,
      revision: sql`${workshopRegistryHeads.revision} + 1`,
      updatedAt: nextHeadUpdatedAt,
    }).where(and(
      eq(workshopRegistryHeads.trustDomain, state.head.trustDomain),
      eq(workshopRegistryHeads.snapshotId, state.head.snapshotId),
      eq(workshopRegistryHeads.currentEtag, state.head.currentEtag),
      eq(workshopRegistryHeads.revision, state.head.revision),
    )).returning({ snapshotId: workshopRegistryHeads.snapshotId });
    if (head === undefined) {
      throw persistenceError('state_conflict', 'Registry head CAS transition was lost');
    }
  }

  const finalizedState: RegistryPostCasReconciliationState = Object.freeze({
    ...state,
    snapshot: currentSnapshot,
  });
  if (state.request.kind === 'release_published') {
    const releaseId = state.request.plannedReleaseId;
    const packageRecordId = state.request.packageRecordId;
    const document = state.releaseDocumentObject;
    if (releaseId === null || packageRecordId === null || document === null) {
      throw persistenceError('data_integrity', 'Registry release visibility facts are incomplete');
    }
    await transaction.insert(workshopPackageReleaseRegistryStates).values({
      releaseId,
      packageRecordId,
      releaseDocumentObjectId: document.objectId,
      firstVisibleSnapshotId: currentSnapshot.snapshotId,
      firstVisibleGeneration: BigInt(currentSnapshot.generation),
      firstVisibleAt: sql`statement_timestamp()`,
    }).onConflictDoNothing();
    const [visibility] = await transaction.select()
      .from(workshopPackageReleaseRegistryStates)
      .where(eq(workshopPackageReleaseRegistryStates.releaseId, releaseId))
      .limit(1)
      .for('update');
    if (visibility === undefined) {
      throw persistenceError('state_conflict', 'Registry release visibility was not created');
    }
    assertExactReleaseVisibility(visibility, finalizedState);
  }

  const [completed] = await transaction.update(workshopRegistryPublicationRequests).set({
    status: 'succeeded',
    claimToken: null,
    claimedBy: null,
    leaseExpiresAt: null,
    completedAt: sql`statement_timestamp()`,
    updatedAt: nextUpdatedAt,
  }).where(and(
    eq(workshopRegistryPublicationRequests.requestId, state.request.requestId),
    eq(workshopRegistryPublicationRequests.status, 'running'),
    eq(workshopRegistryPublicationRequests.claimToken, input.fence.claimToken),
  )).returning({ requestId: workshopRegistryPublicationRequests.requestId });
  if (completed === undefined) {
    throw persistenceError('fence_lost', 'Registry request completion lost its fence');
  }

  return Object.freeze({ changed: true, generation: currentSnapshot.generation });
}

async function readReleasePackageProjection(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    packageRecordId: string;
    environment: RegistryPublicationEnvironment;
  }>,
  publication: RegistryPublicationPersistence<WorkshopDatabaseTransaction>,
): Promise<RegistryReleasePackageProjectionRead | null> {
  const authority = await createDrizzleRegistryAvailabilityAuthorityPersistence(
    input.environment,
    publication,
  ).readCurrentReleasePackageAuthorityBase(
    transaction,
    input.packageRecordId,
  );
  if (authority.package.type === 'dlc') {
    if (authority.publisherAuthority.type !== 'dlc') {
      throw persistenceError(
        'data_integrity',
        'Registry DLC publisher authority is invalid',
      );
    }
    return Object.freeze({
      ...authority.package,
      releases: authority.releases,
      availability: authority.availability,
      availabilityRevision: authority.availabilityRevision,
      availabilityUpdatedAt: authority.availabilityUpdatedAt,
      publisherAuthority: authority.publisherAuthority,
    });
  }
  if (authority.publisherAuthority.type !== 'mod') {
    throw persistenceError(
      'data_integrity',
      'Registry MOD publisher authority is invalid',
    );
  }
  return Object.freeze({
    ...authority.package,
    releases: authority.releases,
    availability: authority.availability,
    availabilityRevision: authority.availabilityRevision,
    availabilityUpdatedAt: authority.availabilityUpdatedAt,
    publisherAuthority: authority.publisherAuthority,
  });
}

async function lockPackageWithdrawalReservation(
  transaction: WorkshopDatabaseTransaction,
  inputValue: Readonly<{
    packageRecordId: string;
    environment: RegistryPublicationEnvironment;
    trustDomain: RegistryPublicationEnvironment;
  }>,
): Promise<RegistryPackageWithdrawalReservationRead> {
  const input = parseInput(packageWithdrawalReservationInputSchema, inputValue);
  ensureExactEnvironment(input.environment, input.trustDomain);
  const packageRecordId = input.packageRecordId;
  const [lockedPackage] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    packageRecordId,
  )).limit(1).for('update');
  if (lockedPackage === undefined) {
    throw persistenceError(
      'not_found',
      'Registry package withdrawal reservation owner was not found',
    );
  }

  const discoveredRequests = await transaction.select({
    requestId: workshopRegistryPublicationRequests.requestId,
    environment: workshopRegistryPublicationRequests.environment,
    trustDomain: workshopRegistryPublicationRequests.trustDomain,
    releasePublicationId: workshopRegistryPublicationRequests.releasePublicationId,
    status: workshopRegistryPublicationRequests.status,
  }).from(workshopRegistryPublicationRequests).where(and(
    eq(workshopRegistryPublicationRequests.packageRecordId, packageRecordId),
    eq(workshopRegistryPublicationRequests.kind, 'release_published'),
  )).orderBy(asc(workshopRegistryPublicationRequests.requestId));
  if (discoveredRequests.length === 0) return Object.freeze({ status: 'clear' });
  if (discoveredRequests.some((request) => (
    request.environment !== input.environment
    || request.trustDomain !== input.trustDomain
  ))) {
    const discovered = discoveredRequests[0]!;
    return Object.freeze({
      status: 'integrity',
      requestId: discovered.requestId,
      requestStatus: discovered.status,
      snapshotStatus: null,
    });
  }

  const releasePublicationIds = [...new Set(discoveredRequests.flatMap((request) => (
    request.releasePublicationId === null ? [] : [request.releasePublicationId]
  )))].sort(compareBinaryText);
  const publications = releasePublicationIds.length === 0
    ? []
    : await transaction.select({
      releasePublicationId: workshopReleasePublications.releasePublicationId,
      packageRecordId: workshopReleasePublications.packageRecordId,
      packageId: workshopReleasePublications.packageId,
      version: workshopReleasePublications.version,
      plannedReleaseId: workshopReleasePublications.plannedReleaseId,
      status: workshopReleasePublications.status,
    }).from(workshopReleasePublications).where(inArray(
      workshopReleasePublications.releasePublicationId,
      releasePublicationIds,
    )).orderBy(asc(workshopReleasePublications.releasePublicationId)).for('update');
  const publicationById = new Map(publications.map((publication) => [
    publication.releasePublicationId,
    publication,
  ]));
  await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
  }).from(workshopPackageReleases).where(eq(
    workshopPackageReleases.packageRecordId,
    packageRecordId,
  )).orderBy(asc(workshopPackageReleases.releaseId)).for('update');

  // Package/publication authority is locked before the global writer. Request
  // and snapshot rows are locked only afterwards, matching claim/finalize.
  await acquireWriterLock(transaction, input.trustDomain);

  const requestRows = await transaction.select().from(
    workshopRegistryPublicationRequests,
  ).where(and(
    eq(workshopRegistryPublicationRequests.packageRecordId, packageRecordId),
    eq(workshopRegistryPublicationRequests.kind, 'release_published'),
  )).orderBy(asc(workshopRegistryPublicationRequests.requestId)).for('update');
  if (
    requestRows.length !== discoveredRequests.length
    || requestRows.some((request, index) => (
      request.requestId !== discoveredRequests[index]?.requestId
      || request.releasePublicationId
        !== discoveredRequests[index]?.releasePublicationId
    ))
  ) {
    const discovered = discoveredRequests[0]!;
    return Object.freeze({
      status: 'integrity',
      requestId: discovered.requestId,
      requestStatus: discovered.status,
      snapshotStatus: null,
    });
  }

  const requestIds = requestRows.map(({ requestId }) => requestId);
  const snapshotRows = await transaction.select().from(
    workshopRegistrySnapshots,
  ).where(inArray(
    workshopRegistrySnapshots.requestId,
    requestIds,
  )).orderBy(asc(workshopRegistrySnapshots.requestId)).for('update');
  const snapshotByRequest = new Map(snapshotRows.map((snapshot) => [
    snapshot.requestId,
    snapshot,
  ]));

  let blocked: Extract<RegistryPackageWithdrawalReservationRead, {
    status: 'blocked';
  }> | null = null;
  for (const requestRow of requestRows) {
    let request: RegistryPublicationRequestRead;
    let snapshot: RegistryPublicationSnapshotRead | null;
    try {
      request = decodeRequestRow(requestRow);
      const snapshotRow = snapshotByRequest.get(request.requestId);
      snapshot = snapshotRow === undefined ? null : decodeSnapshotRow(snapshotRow);
    } catch {
      return Object.freeze({
        status: 'integrity',
        requestId: requestRow.requestId,
        requestStatus: requestRow.status,
        snapshotStatus: snapshotByRequest.get(requestRow.requestId)?.status ?? null,
      });
    }
    const snapshotStatus = snapshot?.status ?? null;
    const publication = request.releasePublicationId === null
      ? undefined
      : publicationById.get(request.releasePublicationId);
    if (
      request.kind !== 'release_published'
      || request.source.kind !== 'release_published'
      || request.packageRecordId !== packageRecordId
      || request.releasePublicationId !== request.source.releasePublicationId
      || request.plannedReleaseId !== request.source.plannedReleaseId
      || publication === undefined
      || publication.packageRecordId !== packageRecordId
      || publication.packageId !== request.source.package.packageId
      || publication.version !== request.source.release.version
      || publication.plannedReleaseId !== request.source.plannedReleaseId
      || (snapshot !== null && (
        snapshot.requestId !== request.requestId
        || snapshot.environment !== request.environment
        || snapshot.trustDomain !== request.trustDomain
        || snapshot.sourceHash !== request.sourceHash
      ))
    ) {
      return Object.freeze({
        status: 'integrity',
        requestId: request.requestId,
        requestStatus: request.status,
        snapshotStatus,
      });
    }
    if (
      request.status === 'succeeded'
      && publication.status === 'succeeded'
      && (snapshotStatus === 'current' || snapshotStatus === 'superseded')
    ) continue;
    if (
      request.status === 'failed'
      && publication.status === 'failed'
      && (
        snapshot === null
        || (
          snapshot.status === 'failed'
          && snapshot.descriptor === null
          && snapshot.objectsVerifiedAt === null
        )
      )
    ) continue;
    const coreActive = publication.status === 'pending'
      || publication.status === 'running';
    const active = (
      coreActive
      && request.status === 'pending'
      && snapshotStatus === null
    )
      || (
        coreActive
        && request.status === 'running'
        && (
          snapshotStatus === null
          || snapshotStatus === 'building'
          || snapshotStatus === 'ready'
        )
      );
    if (!active) {
      return Object.freeze({
        status: 'integrity',
        requestId: request.requestId,
        requestStatus: request.status,
        snapshotStatus,
      });
    }
    blocked ??= Object.freeze({
      status: 'blocked',
      requestId: request.requestId,
      requestStatus: request.status,
      snapshotStatus,
    });
  }
  return blocked ?? Object.freeze({ status: 'clear' });
}

async function hasPublishedReleases(
  transaction: WorkshopDatabaseTransaction,
): Promise<boolean> {
  const [row] = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
  }).from(workshopPackageReleases).limit(1);
  return row !== undefined;
}

export function createDrizzleRegistryPublicationPersistence():
RegistryPublicationPersistence<WorkshopDatabaseTransaction> {
  const persistence: RegistryPublicationPersistence<WorkshopDatabaseTransaction> = {
    lockNonterminalReleaseRequest: (transaction, input) => protect(
      () => lockNonterminalReleaseRequest(transaction, input),
    ),
    prepareRequest: (transaction, input) => protect(
      () => prepareRequest(transaction, input, persistence),
    ),
    claimNextRequest: (transaction, input) => protect(
      () => claimNextRequest(transaction, input),
    ),
    renewClaim: (transaction, input) => protect(
      () => renewClaim(transaction, input),
    ),
    readRequest: (transaction, requestIdInput) => protect(async () => {
      const requestId = parseInput(requestIdSchema, requestIdInput);
      const row = await readRequestRow(transaction, requestId);
      return row === null ? null : decodeRequestRow(row);
    }),
    readRequestByIdempotencyKey: (transaction, inputValue) => protect(async () => {
      const input = parseInput(idempotencyReadInputSchema, inputValue);
      const row = await readRequestByIdempotencyKeyRow(
        transaction,
        input.environment,
        input.idempotencyKey,
      );
      return row === null ? null : decodeRequestRow(row);
    }),
    readHead: (transaction, environmentInput) => protect(async () => {
      const environment = parseInput(environmentSchema, environmentInput);
      const row = await readHeadRow(transaction, environment);
      return row === null ? null : decodeHeadRow(row);
    }),
    readSnapshotByRequest: (transaction, requestIdInput) => protect(async () => {
      const requestId = parseInput(requestIdSchema, requestIdInput);
      const row = await readSnapshotByRequestRow(transaction, requestId);
      return row === null ? null : decodeSnapshotRow(row);
    }),
    readSnapshot: (transaction, snapshotIdInput) => protect(async () => {
      const snapshotId = parseInput(uuidV7Schema, snapshotIdInput);
      const row = await readSnapshotRow(transaction, snapshotId);
      return row === null ? null : decodeSnapshotRow(row);
    }),
    readObject: (transaction, objectIdInput) => protect(async () => {
      const objectId = parseInput(uuidV7Schema, objectIdInput);
      const row = await readObjectRow(transaction, objectId);
      return row === null ? null : decodeObjectRow(row);
    }),
    readReleaseDocumentObject: (transaction, fence) => protect(
      () => readReleaseDocumentObject(transaction, fence),
    ),
    planIndexSnapshot: (transaction, input) => protect(
      () => planIndexSnapshot(transaction, input),
    ),
    recordObjectWritten: (transaction, input) => protect(
      () => recordObjectWritten(transaction, input),
    ),
    recordObjectVerified: (transaction, input) => protect(
      () => recordObjectVerified(transaction, input),
    ),
    recordSnapshotReady: (transaction, input) => protect(
      () => recordSnapshotReady(transaction, input),
    ),
    recordPreCasFailure: (transaction, input) => protect(
      () => recordPreCasFailure(transaction, input),
    ),
    readPostCasReconciliationState: (transaction, fence) => protect(
      () => readPostCasReconciliationState(transaction, fence),
    ),
    readFinalizedPostCasReconciliationState: (transaction, requestId) => protect(
      () => readFinalizedPostCasReconciliationState(transaction, requestId),
    ),
    readReleasePackageProjection: (transaction, input) => protect(
      () => readReleasePackageProjection(transaction, input, persistence),
    ),
    lockPackageWithdrawalReservation: (transaction, packageRecordId) => protect(
      () => lockPackageWithdrawalReservation(transaction, packageRecordId),
    ),
    hasPublishedReleases: (transaction) => protect(
      () => hasPublishedReleases(transaction),
    ),
    finalizePostCas: (transaction, input) => protect(
      () => finalizePostCas(transaction, input),
    ),
  };
  return Object.freeze(persistence);
}
