import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  eq,
  inArray,
  sql,
} from 'drizzle-orm';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import {
  workshopBlobCleanupRuns,
  workshopPackageReleaseRegistryStates,
  workshopPackageVersionWorkflows,
  workshopPublicationAttempts,
  workshopRegistryHeads,
  workshopRegistryObjects,
  workshopRegistryPublicationRequests,
  workshopRegistrySnapshots,
  workshopReleasePublications,
} from '@/platform/database/schema';
import type {
  WorkshopDatabaseExecutor,
  WorkshopDatabaseTransaction,
} from '@/platform/database/server';

import {
  acquireWriterLock,
} from './publication/drizzle-persistence-records';
import {
  WorkshopRegistryHistoryAdoptionError,
  type WorkshopRegistryHistoryAdoptionCandidate,
  type WorkshopRegistryHistoryAdoptionPersistencePort,
  type WorkshopRegistryExpectedMigrationJournal,
} from './history-adoption';

const uuidV7Schema = z.uuidv7();
const maximumAdoptableGeneration = 9_223_372_036_854_775_806n;
const expectedJournalEntrySchema = z.strictObject({
  id: z.string().regex(/^[1-9][0-9]*$/u),
  hash: z.string().regex(/^[0-9a-f]{64}$/u),
  createdAt: z.string().regex(/^[1-9][0-9]*$/u),
});
const expectedJournalSchema = z.array(expectedJournalEntrySchema).min(1)
  .superRefine((journal, context) => {
    journal.forEach((entry, index) => {
      if (
        entry.id !== String(index + 1)
        || (
          index > 0
          && BigInt(entry.createdAt) <= BigInt(journal[index - 1]!.createdAt)
        )
      ) {
        context.addIssue({
          code: 'custom',
          path: [index],
          message: 'Expected migration journal must be exact and ordered',
        });
      }
    });
  });

type AdoptionRows = Readonly<{
  requests: readonly (
    typeof workshopRegistryPublicationRequests.$inferSelect
  )[];
  objects: readonly (typeof workshopRegistryObjects.$inferSelect)[];
  snapshots: readonly (typeof workshopRegistrySnapshots.$inferSelect)[];
  heads: readonly (typeof workshopRegistryHeads.$inferSelect)[];
  releaseStates: readonly (
    typeof workshopPackageReleaseRegistryStates.$inferSelect
  )[];
}>;

function fail(
  code:
    | 'REGISTRY_HISTORY_DATABASE_BUSY'
    | 'REGISTRY_HISTORY_DATABASE_MISMATCH'
    | 'REGISTRY_HISTORY_INFRASTRUCTURE_FAILED',
  cause?: unknown,
): never {
  throw new WorkshopRegistryHistoryAdoptionError(
    code,
    cause === undefined ? undefined : { cause },
  );
}

function canonicalEqual(left: unknown, right: unknown): boolean {
  try {
    return requireCanonicalJson(left) === requireCanonicalJson(right);
  } catch (error) {
    return fail('REGISTRY_HISTORY_DATABASE_MISMATCH', error);
  }
}

function sameInstant(left: Date | null, right: Date): boolean {
  return left instanceof Date && left.getTime() === right.getTime();
}

function storeIdentity(
  environment: WorkshopRegistryHistoryAdoptionCandidate['environment'],
): 'workshop-blob-public' | 'workshop-preview-blob-public' {
  return environment === 'production'
    ? 'workshop-blob-public'
    : 'workshop-preview-blob-public';
}

async function readAdoptionRows(
  transaction: WorkshopDatabaseTransaction,
): Promise<AdoptionRows> {
  const [requests, objects, snapshots, heads, releaseStates] = await Promise.all([
    transaction.select().from(workshopRegistryPublicationRequests).limit(2),
    transaction.select().from(workshopRegistryObjects).limit(2),
    transaction.select().from(workshopRegistrySnapshots).limit(2),
    transaction.select().from(workshopRegistryHeads).limit(2),
    transaction.select().from(workshopPackageReleaseRegistryStates).limit(1),
  ]);
  return Object.freeze({
    requests,
    objects,
    snapshots,
    heads,
    releaseStates,
  });
}

async function assertNoActivePublicationWork(
  transaction: WorkshopDatabaseTransaction,
): Promise<void> {
  const [
    activePublication,
    activeAttempt,
    publishingWorkflow,
    activeCleanup,
  ] = await Promise.all([
    transaction.select({
      id: workshopReleasePublications.releasePublicationId,
    }).from(workshopReleasePublications).where(inArray(
      workshopReleasePublications.status,
      ['pending', 'running'],
    )).limit(1),
    transaction.select({
      id: workshopPublicationAttempts.attemptId,
    }).from(workshopPublicationAttempts).where(inArray(
      workshopPublicationAttempts.status,
      ['pending', 'running'],
    )).limit(1),
    transaction.select({
      id: workshopPackageVersionWorkflows.workItemId,
    }).from(workshopPackageVersionWorkflows).where(eq(
      workshopPackageVersionWorkflows.status,
      'publishing',
    )).limit(1),
    transaction.select({
      id: workshopBlobCleanupRuns.cleanupRunId,
    }).from(workshopBlobCleanupRuns).where(eq(
      workshopBlobCleanupRuns.status,
      'active',
    )).limit(1),
  ]);
  if (
    activePublication.length !== 0
    || activeAttempt.length !== 0
    || publishingWorkflow.length !== 0
    || activeCleanup.length !== 0
  ) {
    return fail('REGISTRY_HISTORY_DATABASE_BUSY');
  }
}

type JournalExistenceRow = Readonly<{ exists: boolean }>;
type JournalRow = Readonly<{
  id: string;
  hash: string;
  createdAt: string;
}>;

async function assertExactMigrationJournal(
  transaction: WorkshopDatabaseTransaction,
  expected: WorkshopRegistryExpectedMigrationJournal,
): Promise<void> {
  const existence = await transaction.execute<JournalExistenceRow>(sql`
    select to_regclass('drizzle.__workshop_migrations') is not null as "exists"
  `);
  if (existence.rows.length !== 1 || existence.rows[0]?.exists !== true) {
    return fail('REGISTRY_HISTORY_DATABASE_MISMATCH');
  }
  const recorded = await transaction.execute<JournalRow>(sql`
    select
      migration_journal.id::text as "id",
      migration_journal.hash,
      migration_journal.created_at::text as "createdAt"
    from drizzle.__workshop_migrations as migration_journal
    order by migration_journal.id asc
  `);
  if (
    recorded.rows.length !== expected.length
    || recorded.rows.some((row, index) => {
      const planned = expected[index];
      return planned === undefined
        || row.id !== planned.id
        || row.hash !== planned.hash
        || row.createdAt !== planned.createdAt;
    })
  ) {
    return fail('REGISTRY_HISTORY_DATABASE_MISMATCH');
  }
}

function isEmpty(rows: AdoptionRows): boolean {
  return rows.requests.length === 0
    && rows.objects.length === 0
    && rows.snapshots.length === 0
    && rows.heads.length === 0
    && rows.releaseStates.length === 0;
}

function isExactAdoption(
  rows: AdoptionRows,
  candidate: WorkshopRegistryHistoryAdoptionCandidate,
): boolean {
  if (
    rows.requests.length !== 1
    || rows.objects.length !== 1
    || rows.snapshots.length !== 1
    || rows.heads.length !== 1
    || rows.releaseStates.length !== 0
  ) {
    return false;
  }
  const request = rows.requests[0]!;
  const object = rows.objects[0]!;
  const snapshot = rows.snapshots[0]!;
  const head = rows.heads[0]!;
  const generation = BigInt(candidate.descriptor.generation);
  const descriptorCreatedAt = new Date(candidate.descriptor.createdAt);
  const descriptorExpiresAt = new Date(candidate.descriptor.expiresAt);
  const transitionBase = Math.max(
    candidate.currentUploadedAt.getTime(),
    candidate.index.uploadedAt.getTime(),
    descriptorCreatedAt.getTime(),
  );
  const transitionAt = (offset: number) => new Date(
    transitionBase + offset,
  );

  return request.environment === candidate.environment
    && request.trustDomain === candidate.trustDomain
    && request.kind === 'snapshot_renewal'
    && request.idempotencyKey === candidate.idempotencyKey
    && request.packageRecordId === null
    && request.releaseId === null
    && request.releasePublicationId === null
    && request.plannedReleaseId === null
    && request.sourceAvailabilityRevision === null
    && sameInstant(request.sourceChangedAt, descriptorCreatedAt)
    && canonicalEqual(request.sourceEnvelope, candidate.sourceEnvelope)
    && request.sourceHash === candidate.sourceHash
    && request.status === 'succeeded'
    && request.allocatedGeneration === generation
    && request.attemptCount === 1
    && request.claimToken === null
    && request.claimedBy === null
    && request.leaseExpiresAt === null
    && request.failureEnvelope === null
    && request.failureHash === null
    && sameInstant(request.completedAt, candidate.currentUploadedAt)
    && sameInstant(request.createdAt, descriptorCreatedAt)
    && sameInstant(request.updatedAt, transitionAt(6))
    && object.environment === candidate.environment
    && object.trustDomain === candidate.trustDomain
    && object.storeIdentity === storeIdentity(candidate.environment)
    && object.kind === 'index'
    && object.releasePublicationId === null
    && object.plannedReleaseId === null
    && object.pathname === candidate.index.pathname
    && object.canonicalSha256 === candidate.index.sha256
    && object.canonicalByteLength === candidate.index.byteLength
    && object.representationSha256 === candidate.index.sha256
    && object.representationByteLength === candidate.index.byteLength
    && object.mediaType === 'application/json'
    && object.contentEncoding === null
    && object.status === 'verified'
    && object.url === candidate.index.url
    && object.etag === candidate.index.etag
    && sameInstant(object.writtenAt, candidate.index.uploadedAt)
    && sameInstant(object.verifiedAt, candidate.index.uploadedAt)
    && sameInstant(object.createdAt, candidate.index.uploadedAt)
    && sameInstant(object.updatedAt, transitionAt(2))
    && snapshot.requestId === request.requestId
    && snapshot.previousSnapshotId === null
    && snapshot.environment === candidate.environment
    && snapshot.trustDomain === candidate.trustDomain
    && snapshot.generation === generation
    && snapshot.sourceHash === candidate.sourceHash
    && snapshot.indexObjectId === object.objectId
    && snapshot.indexPathname === candidate.index.pathname
    && snapshot.indexSha256 === candidate.index.sha256
    && snapshot.indexByteLength === candidate.index.byteLength
    && snapshot.status === 'current'
    && canonicalEqual(snapshot.descriptorEnvelope, candidate.descriptor)
    && snapshot.descriptorHash === candidate.descriptorHash
    && snapshot.signatureAlgorithm === 'Ed25519'
    && snapshot.signingKeyId === candidate.descriptor.signature.keyId
    && sameInstant(snapshot.descriptorCreatedAt, descriptorCreatedAt)
    && sameInstant(snapshot.descriptorExpiresAt, descriptorExpiresAt)
    && snapshot.expectedCurrentEtag === null
    && snapshot.expectedHeadRevision === null
    && snapshot.currentEtag === candidate.currentEtag
    && sameInstant(snapshot.objectsVerifiedAt, candidate.index.uploadedAt)
    && sameInstant(snapshot.pointerSwitchedAt, candidate.currentUploadedAt)
    && sameInstant(snapshot.publishedAt, candidate.currentUploadedAt)
    && snapshot.supersededAt === null
    && snapshot.failedAt === null
    && snapshot.failureEnvelope === null
    && snapshot.failureHash === null
    && sameInstant(snapshot.recordedAt, descriptorCreatedAt)
    && sameInstant(snapshot.updatedAt, transitionAt(4))
    && head.trustDomain === candidate.trustDomain
    && head.environment === candidate.environment
    && head.snapshotId === snapshot.snapshotId
    && head.generation === generation
    && head.indexPathname === candidate.index.pathname
    && head.indexSha256 === candidate.index.sha256
    && head.descriptorHash === candidate.descriptorHash
    && head.currentEtag === candidate.currentEtag
    && head.revision === 0
    && sameInstant(head.updatedAt, transitionAt(5));
}

function classifyRows(
  rows: AdoptionRows,
  candidate: WorkshopRegistryHistoryAdoptionCandidate,
): 'adoptable' | 'unchanged' {
  if (isEmpty(rows)) return 'adoptable';
  if (isExactAdoption(rows, candidate)) return 'unchanged';
  return fail('REGISTRY_HISTORY_DATABASE_MISMATCH');
}

function parseGeneration(candidate: WorkshopRegistryHistoryAdoptionCandidate): bigint {
  let generation: bigint;
  try {
    generation = BigInt(candidate.descriptor.generation);
  } catch (error) {
    return fail('REGISTRY_HISTORY_DATABASE_MISMATCH', error);
  }
  if (generation < 1n || generation > maximumAdoptableGeneration) {
    return fail('REGISTRY_HISTORY_DATABASE_MISMATCH');
  }
  return generation;
}

async function insertAdoption(
  transaction: WorkshopDatabaseTransaction,
  candidate: WorkshopRegistryHistoryAdoptionCandidate,
  generateId: () => string,
): Promise<void> {
  const generation = parseGeneration(candidate);
  const requestId = uuidV7Schema.parse(generateId());
  const objectId = uuidV7Schema.parse(generateId());
  const snapshotId = uuidV7Schema.parse(generateId());
  const claimToken = uuidV7Schema.parse(generateId());
  const descriptorCreatedAt = new Date(candidate.descriptor.createdAt);
  const descriptorExpiresAt = new Date(candidate.descriptor.expiresAt);
  const completedAt = new Date(candidate.currentUploadedAt);
  const transitionBase = Math.max(
    completedAt.getTime(),
    candidate.index.uploadedAt.getTime(),
    descriptorCreatedAt.getTime(),
  );
  const transitionAt = (offset: number) => new Date(
    transitionBase + offset,
  );
  const [request] = await transaction.insert(
    workshopRegistryPublicationRequests,
  ).values({
    requestId,
    environment: candidate.environment,
    trustDomain: candidate.trustDomain,
    kind: 'snapshot_renewal',
    idempotencyKey: candidate.idempotencyKey,
    sourceChangedAt: descriptorCreatedAt,
    sourceEnvelope: candidate.sourceEnvelope,
    sourceHash: candidate.sourceHash,
    attemptCount: 0,
    createdAt: descriptorCreatedAt,
    updatedAt: descriptorCreatedAt,
  }).returning({
    queueOrdinal: workshopRegistryPublicationRequests.queueOrdinal,
  });
  if (request === undefined) {
    return fail('REGISTRY_HISTORY_INFRASTRUCTURE_FAILED');
  }
  const [runningRequest] = await transaction.update(
    workshopRegistryPublicationRequests,
  ).set({
    status: 'running',
    allocatedGeneration: generation,
    attemptCount: 1,
    claimToken,
    claimedBy: 'registry-history-adoption',
    leaseExpiresAt: transitionAt(15 * 60 * 1_000),
    updatedAt: transitionAt(1),
  }).where(eq(
    workshopRegistryPublicationRequests.requestId,
    requestId,
  )).returning({
    requestId: workshopRegistryPublicationRequests.requestId,
  });
  if (runningRequest === undefined) {
    return fail('REGISTRY_HISTORY_INFRASTRUCTURE_FAILED');
  }

  await transaction.insert(workshopRegistryObjects).values({
    objectId,
    environment: candidate.environment,
    trustDomain: candidate.trustDomain,
    storeIdentity: storeIdentity(candidate.environment),
    kind: 'index',
    pathname: candidate.index.pathname,
    canonicalSha256: candidate.index.sha256,
    canonicalByteLength: candidate.index.byteLength,
    representationSha256: candidate.index.sha256,
    representationByteLength: candidate.index.byteLength,
    mediaType: 'application/json',
    contentEncoding: null,
    createdAt: candidate.index.uploadedAt,
    updatedAt: candidate.index.uploadedAt,
  });
  const [writtenObject] = await transaction.update(
    workshopRegistryObjects,
  ).set({
    status: 'written',
    url: candidate.index.url,
    etag: candidate.index.etag,
    writtenAt: candidate.index.uploadedAt,
    updatedAt: transitionAt(1),
  }).where(eq(
    workshopRegistryObjects.objectId,
    objectId,
  )).returning({ objectId: workshopRegistryObjects.objectId });
  if (writtenObject === undefined) {
    return fail('REGISTRY_HISTORY_INFRASTRUCTURE_FAILED');
  }
  const [verifiedObject] = await transaction.update(
    workshopRegistryObjects,
  ).set({
    status: 'verified',
    verifiedAt: candidate.index.uploadedAt,
    updatedAt: transitionAt(2),
  }).where(eq(
    workshopRegistryObjects.objectId,
    objectId,
  )).returning({ objectId: workshopRegistryObjects.objectId });
  if (verifiedObject === undefined) {
    return fail('REGISTRY_HISTORY_INFRASTRUCTURE_FAILED');
  }
  await transaction.insert(workshopRegistrySnapshots).values({
    snapshotId,
    requestId,
    previousSnapshotId: null,
    environment: candidate.environment,
    trustDomain: candidate.trustDomain,
    generation,
    sourceHash: candidate.sourceHash,
    indexObjectId: objectId,
    indexPathname: candidate.index.pathname,
    indexSha256: candidate.index.sha256,
    indexByteLength: candidate.index.byteLength,
    status: 'building',
    recordedAt: descriptorCreatedAt,
    updatedAt: descriptorCreatedAt,
  });
  const [readySnapshot] = await transaction.update(
    workshopRegistrySnapshots,
  ).set({
    status: 'ready',
    descriptorEnvelope: candidate.descriptor,
    descriptorHash: candidate.descriptorHash,
    signatureAlgorithm: 'Ed25519',
    signingKeyId: candidate.descriptor.signature.keyId,
    descriptorCreatedAt,
    descriptorExpiresAt,
    objectsVerifiedAt: candidate.index.uploadedAt,
    updatedAt: transitionAt(3),
  }).where(eq(
    workshopRegistrySnapshots.snapshotId,
    snapshotId,
  )).returning({ snapshotId: workshopRegistrySnapshots.snapshotId });
  if (readySnapshot === undefined) {
    return fail('REGISTRY_HISTORY_INFRASTRUCTURE_FAILED');
  }
  const [currentSnapshot] = await transaction.update(
    workshopRegistrySnapshots,
  ).set({
    status: 'current',
    currentEtag: candidate.currentEtag,
    pointerSwitchedAt: completedAt,
    publishedAt: completedAt,
    updatedAt: transitionAt(4),
  }).where(eq(
    workshopRegistrySnapshots.snapshotId,
    snapshotId,
  )).returning({ snapshotId: workshopRegistrySnapshots.snapshotId });
  if (currentSnapshot === undefined) {
    return fail('REGISTRY_HISTORY_INFRASTRUCTURE_FAILED');
  }
  await transaction.insert(workshopRegistryHeads).values({
    trustDomain: candidate.trustDomain,
    environment: candidate.environment,
    snapshotId,
    generation,
    indexPathname: candidate.index.pathname,
    indexSha256: candidate.index.sha256,
    descriptorHash: candidate.descriptorHash,
    currentEtag: candidate.currentEtag,
    revision: 0,
    updatedAt: transitionAt(5),
  });
  const [succeededRequest] = await transaction.update(
    workshopRegistryPublicationRequests,
  ).set({
    status: 'succeeded',
    claimToken: null,
    claimedBy: null,
    leaseExpiresAt: null,
    completedAt,
    updatedAt: transitionAt(6),
  }).where(eq(
    workshopRegistryPublicationRequests.requestId,
    requestId,
  )).returning({
    requestId: workshopRegistryPublicationRequests.requestId,
  });
  if (succeededRequest === undefined) {
    return fail('REGISTRY_HISTORY_INFRASTRUCTURE_FAILED');
  }

  await transaction.execute(sql`
    select setval(
      'workshop_registry_generation_seq',
      greatest(
        (select last_value from workshop_registry_generation_seq),
        ${generation}
      ),
      true
    )
  `);
  await transaction.execute(sql`
    select setval(
      'workshop_registry_queue_ordinal_seq',
      greatest(
        (select last_value from workshop_registry_queue_ordinal_seq),
        ${request.queueOrdinal}
      ),
      true
    )
  `);
}

export type DrizzleRegistryHistoryAdoptionOptions = Readonly<{
  execute: WorkshopDatabaseExecutor;
  expectedJournal: WorkshopRegistryExpectedMigrationJournal;
  generateId?: () => string;
}>;

export function createDrizzleRegistryHistoryAdoptionPersistence(
  options: DrizzleRegistryHistoryAdoptionOptions,
): WorkshopRegistryHistoryAdoptionPersistencePort {
  const generateId = options.generateId ?? uuidV7;
  const parsedExpectedJournal = expectedJournalSchema.safeParse(
    options.expectedJournal,
  );
  if (!parsedExpectedJournal.success) {
    return fail('REGISTRY_HISTORY_DATABASE_MISMATCH');
  }
  const expectedJournal = parsedExpectedJournal.data;

  return Object.freeze({
    async inspect(candidate) {
      try {
        return await options.execute((database) => database.transaction(
          async (transaction) => {
            await acquireWriterLock(transaction, candidate.trustDomain);
            await assertExactMigrationJournal(transaction, expectedJournal);
            await assertNoActivePublicationWork(transaction);
            return classifyRows(await readAdoptionRows(transaction), candidate);
          },
        ));
      } catch (error) {
        if (error instanceof WorkshopRegistryHistoryAdoptionError) throw error;
        return fail('REGISTRY_HISTORY_INFRASTRUCTURE_FAILED', error);
      }
    },
    async apply(candidate, recheckFence) {
      try {
        return await options.execute((database) => database.transaction(
          async (transaction) => {
            await acquireWriterLock(transaction, candidate.trustDomain);
            await assertExactMigrationJournal(transaction, expectedJournal);
            await assertNoActivePublicationWork(transaction);
            const disposition = classifyRows(
              await readAdoptionRows(transaction),
              candidate,
            );
            await recheckFence();
            await assertExactMigrationJournal(transaction, expectedJournal);
            await assertNoActivePublicationWork(transaction);
            const fencedDisposition = classifyRows(
              await readAdoptionRows(transaction),
              candidate,
            );
            if (fencedDisposition !== disposition) {
              return fail('REGISTRY_HISTORY_DATABASE_MISMATCH');
            }
            if (disposition === 'unchanged') return false;
            await insertAdoption(transaction, candidate, generateId);
            if (
              classifyRows(
                await readAdoptionRows(transaction),
                candidate,
              ) !== 'unchanged'
            ) {
              return fail('REGISTRY_HISTORY_DATABASE_MISMATCH');
            }
            return true;
          },
        ));
      } catch (error) {
        if (error instanceof WorkshopRegistryHistoryAdoptionError) throw error;
        return fail('REGISTRY_HISTORY_INFRASTRUCTURE_FAILED', error);
      }
    },
  });
}
