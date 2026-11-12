import 'server-only';

import { and, asc, eq, exists, inArray, lte, ne, notExists, sql } from 'drizzle-orm';

import type { WorkshopDatabaseExecutor, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { runWorkshopTransaction } from '@daoyuan/database/workshop/server';
import {
  WORKSHOP_PUBLICATION_MAX_RECOVERY_RESTARTS,
  workshopPackageReleases,
  workshopPublicationAttempts,
  workshopRegistryPublicationRequests,
  workshopReleasePublications,
} from '@daoyuan/database/workshop/schema';
import {
  publicationAttemptLeaseExpiredFailureV1,
  publicationExecutionFenceSchemaV1,
} from '@daoyuan/publication/domain/attempt';
import type { WorkshopRegistryPublicationRecoveryService } from '@daoyuan/publication/domain';
import { recordFailure } from './drizzle-persistence/attempt-lifecycle';

const RECOVERY_COOLDOWN_MINUTES = 5;
const PRE_REGISTRY_SETTLEMENT_LIMIT = 10;

/**
 * No unresolved Registry writer/CAS exists, so expiry can revoke this generation
 * without provider I/O or an automatic replay of the unchanged build. The
 * publication lock serializes renewal, request preparation, finalization and
 * manual retry. Keep both lifecycle updates in the caller's one transaction:
 * interruption rolls them back and the next scheduled scan can try again.
 */
async function settleExpiredPreRegistryPublications(
  transaction: WorkshopDatabaseTransaction,
  environment: 'preview' | 'production',
) {
  const eligible = (publicationIds?: string[]) => transaction.select({
    releasePublicationId: workshopReleasePublications.releasePublicationId,
    attemptId: workshopPublicationAttempts.attemptId,
    workflowRunId: workshopPublicationAttempts.workflowRunId,
    generation: workshopPublicationAttempts.generation,
  }).from(workshopReleasePublications).innerJoin(workshopPublicationAttempts, and(
    eq(workshopPublicationAttempts.attemptId, workshopReleasePublications.activeAttemptId),
    eq(workshopPublicationAttempts.releasePublicationId, workshopReleasePublications.releasePublicationId),
    eq(workshopPublicationAttempts.generation, workshopReleasePublications.leaseGeneration),
  )).where(and(
    publicationIds === undefined
      ? undefined
      : inArray(workshopReleasePublications.releasePublicationId, publicationIds),
    eq(workshopReleasePublications.status, 'running'),
    eq(workshopPublicationAttempts.status, 'running'),
    lte(workshopPublicationAttempts.leaseExpiresAt, sql`statement_timestamp()`),
    sql`${workshopReleasePublications.inputEnvelope} -> 'data' ->> 'environment' = ${environment}`,
    // Failed requests are terminal pre-CAS history, not active writer work.
    // Every other status still excludes settlement, regardless of its attempt.
    notExists(transaction.select({ id: workshopRegistryPublicationRequests.requestId })
      .from(workshopRegistryPublicationRequests).where(and(
        eq(
          workshopRegistryPublicationRequests.releasePublicationId,
          workshopReleasePublications.releasePublicationId,
        ),
        ne(workshopRegistryPublicationRequests.status, 'failed'),
      ))),
    notExists(transaction.select({ id: workshopPackageReleases.releaseId })
      .from(workshopPackageReleases).where(eq(
        workshopPackageReleases.releasePublicationId,
        workshopReleasePublications.releasePublicationId,
      ))),
  )).orderBy(
    asc(workshopPublicationAttempts.leaseExpiresAt),
    asc(workshopReleasePublications.releasePublicationId),
  );

  const candidates = await eligible().limit(PRE_REGISTRY_SETTLEMENT_LIMIT).for('update', {
    of: workshopReleasePublications,
    skipLocked: true,
  });

  if (candidates.length === 0) return [];
  // The lease can renew without changing the publication row. Recheck in a
  // fresh statement after taking the parent locks, so the scan cannot settle
  // an attempt whose renewal committed before the lock was acquired.
  const locked = await eligible(candidates.map(candidate => candidate.releasePublicationId));
  const fences = locked.map(candidate => publicationExecutionFenceSchemaV1.parse(candidate));
  for (const fence of fences) {
    const result = await recordFailure(transaction, {
      ...fence,
      failure: publicationAttemptLeaseExpiredFailureV1,
    });
    if (!result.ok) throw new Error('Workshop pre-Registry settlement lost its locked fence');
  }
  return fences;
}

type ExpiredPublicationWorkflow = Readonly<{
  kind: 'eligible';
  requestId: string;
  releasePublicationId: string;
  attemptId: string;
  workflowRunId: string;
  generation: number;
  recoveryAttemptCount: number;
  recoveryClaimedAt: Date | null;
}>;

type ExpiredPublicationWorkflowHead = ExpiredPublicationWorkflow
  | Readonly<{ kind: 'inconsistent'; requestId: string }>;

async function readExpiredHead(
  transaction: WorkshopDatabaseTransaction,
  environment: 'preview' | 'production',
) {
  const rows = await transaction.select().from(workshopRegistryPublicationRequests)
    .where(and(
      eq(workshopRegistryPublicationRequests.environment, environment),
      eq(workshopRegistryPublicationRequests.trustDomain, environment),
      eq(workshopRegistryPublicationRequests.kind, 'release_published'),
      eq(workshopRegistryPublicationRequests.status, 'running'),
      lte(workshopRegistryPublicationRequests.leaseExpiresAt, sql`statement_timestamp()`),
    )).orderBy(asc(workshopRegistryPublicationRequests.queueOrdinal)).limit(1);
  return rows[0] ?? null;
}

async function readPublication(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
) {
  const rows = await transaction.select().from(workshopReleasePublications).where(eq(
    workshopReleasePublications.releasePublicationId,
    releasePublicationId,
  )).limit(1);
  return rows[0] ?? null;
}

async function readAttempt(
  transaction: WorkshopDatabaseTransaction,
  attemptId: string,
) {
  const rows = await transaction.select({
    attemptId: workshopPublicationAttempts.attemptId,
    releasePublicationId: workshopPublicationAttempts.releasePublicationId,
    status: workshopPublicationAttempts.status,
    workflowRunId: workshopPublicationAttempts.workflowRunId,
    generation: workshopPublicationAttempts.generation,
    recoveryAttemptCount: workshopPublicationAttempts.recoveryAttemptCount,
    recoveryClaimedAt: workshopPublicationAttempts.recoveryClaimedAt,
    expired: sql<boolean | null>`${workshopPublicationAttempts.leaseExpiresAt} <= statement_timestamp()`,
  }).from(workshopPublicationAttempts).where(eq(
    workshopPublicationAttempts.attemptId,
    attemptId,
  )).limit(1);
  return rows[0] ?? null;
}

export async function readExpiredPublicationWorkflowHead(
  transaction: WorkshopDatabaseTransaction,
  environment: 'preview' | 'production',
): Promise<ExpiredPublicationWorkflowHead | null> {
  const head = await readExpiredHead(transaction, environment);
  if (head === null) return null;
  const inconsistent = Object.freeze({
    kind: 'inconsistent' as const,
    requestId: head.requestId,
  });
  if (
    head.releasePublicationId === null
    || head.claimToken === null
    || head.claimedBy !== `release-publication:${head.claimToken}`
  ) return inconsistent;

  const publication = await readPublication(
    transaction,
    head.releasePublicationId,
  );
  const attempt = await readAttempt(transaction, head.claimToken);
  if (
    publication?.status !== 'running'
    || publication.activeAttemptId !== head.claimToken
    || attempt?.status !== 'running'
    || attempt.releasePublicationId !== head.releasePublicationId
    || attempt.workflowRunId === null
    || attempt.generation !== publication.leaseGeneration
    || attempt.expired === null
  ) return inconsistent;
  if (!attempt.expired) return null;
  return Object.freeze({
    kind: 'eligible' as const,
    requestId: head.requestId,
    releasePublicationId: head.releasePublicationId,
    attemptId: attempt.attemptId,
    workflowRunId: attempt.workflowRunId,
    generation: attempt.generation,
    recoveryAttemptCount: attempt.recoveryAttemptCount,
    recoveryClaimedAt: attempt.recoveryClaimedAt,
  });
}

export async function claimExpiredPublicationWorkflow(
  transaction: WorkshopDatabaseTransaction,
  environment: 'preview' | 'production',
  expected: ExpiredPublicationWorkflow,
): Promise<'claimed' | 'cooldown' | 'settle_exhausted' | 'lost'> {
  const current = await readExpiredPublicationWorkflowHead(transaction, environment);
  if (
    current?.kind !== 'eligible'
    || current.requestId !== expected.requestId
    || current.releasePublicationId !== expected.releasePublicationId
    || current.attemptId !== expected.attemptId
    || current.workflowRunId !== expected.workflowRunId
    || current.generation !== expected.generation
    || current.recoveryAttemptCount !== expected.recoveryAttemptCount
  ) return 'lost';
  // Settlement first renews the exact fences, so one that fails after the
  // renewal is not rescanned until those leases expire again.
  if (current.recoveryAttemptCount >= WORKSHOP_PUBLICATION_MAX_RECOVERY_RESTARTS) {
    return 'settle_exhausted';
  }
  const [claimed] = await transaction.update(workshopPublicationAttempts).set({
    recoveryAttemptCount: sql`${workshopPublicationAttempts.recoveryAttemptCount} + 1`,
    recoveryClaimedAt: sql`date_trunc('milliseconds', statement_timestamp())`,
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, current.attemptId),
    eq(workshopPublicationAttempts.status, 'running'),
    eq(workshopPublicationAttempts.workflowRunId, current.workflowRunId),
    eq(workshopPublicationAttempts.generation, current.generation),
    eq(workshopPublicationAttempts.recoveryAttemptCount, current.recoveryAttemptCount),
    lte(workshopPublicationAttempts.leaseExpiresAt, sql`statement_timestamp()`),
    exists(transaction.select({ id: workshopReleasePublications.releasePublicationId })
      .from(workshopReleasePublications).where(and(
        eq(workshopReleasePublications.releasePublicationId, current.releasePublicationId),
        eq(workshopReleasePublications.status, 'running'),
        eq(workshopReleasePublications.activeAttemptId, current.attemptId),
        eq(workshopReleasePublications.leaseGeneration, current.generation),
      ))),
    exists(transaction.select({ id: workshopRegistryPublicationRequests.requestId })
      .from(workshopRegistryPublicationRequests).where(and(
        eq(workshopRegistryPublicationRequests.requestId, current.requestId),
        eq(workshopRegistryPublicationRequests.environment, environment),
        eq(workshopRegistryPublicationRequests.trustDomain, environment),
        eq(workshopRegistryPublicationRequests.kind, 'release_published'),
        eq(workshopRegistryPublicationRequests.status, 'running'),
        eq(workshopRegistryPublicationRequests.releasePublicationId, current.releasePublicationId),
        eq(workshopRegistryPublicationRequests.claimToken, current.attemptId),
        eq(workshopRegistryPublicationRequests.claimedBy, `release-publication:${current.attemptId}`),
        lte(workshopRegistryPublicationRequests.leaseExpiresAt, sql`statement_timestamp()`),
      ))),
    sql`(${workshopPublicationAttempts.recoveryClaimedAt} is null
      or ${workshopPublicationAttempts.recoveryClaimedAt}
        <= statement_timestamp() - interval '${sql.raw(String(RECOVERY_COOLDOWN_MINUTES))} minutes')`,
  )).returning({ attemptId: workshopPublicationAttempts.attemptId });
  return claimed ? 'claimed' : 'cooldown';
}

export function createWorkshopPublicationRecoveryService(
  environment: 'preview' | 'production',
  execute: WorkshopDatabaseExecutor,
) {
  const databaseEnvironment = { DAOYUAN_ENVIRONMENT: environment };
  return Object.freeze({
    settleExpiredPreRegistry: () => execute((database) => runWorkshopTransaction(
      database,
      'publication_recovery_settle_pre_registry',
      (transaction) => settleExpiredPreRegistryPublications(transaction, environment),
    ), databaseEnvironment),
    readExpiredHead: () => execute((database) => runWorkshopTransaction(
      database,
      'publication_recovery_read',
      (transaction) => readExpiredPublicationWorkflowHead(transaction, environment),
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    ), databaseEnvironment),
    claimExpired: (candidate: ExpiredPublicationWorkflow) => execute(
      (database) => runWorkshopTransaction(
        database,
        'publication_recovery_claim',
        (transaction) => claimExpiredPublicationWorkflow(
          transaction,
          environment,
          candidate,
        ),
      ),
      databaseEnvironment,
    ),
    /**
     * Call only after `claimExpired` returned `settle_exhausted` for this
     * candidate and the provider reported its exact Workflow run terminal.
     */
    settleExhausted: (
      candidate: ExpiredPublicationWorkflow,
      registry: WorkshopRegistryPublicationRecoveryService,
    ) => registry.settleExhaustedReleaseExecution({
      address: {
        releasePublicationId: candidate.releasePublicationId,
        attemptId: candidate.attemptId,
        workflowRunId: candidate.workflowRunId,
        generation: candidate.generation,
      },
      phase: {
        owner: 'registry',
        phase: 'publish_registry_snapshot',
        registryRequestId: candidate.requestId,
      },
      // Lease expiry is the domain fact; the provider's terminal cause is not.
      failure: publicationAttemptLeaseExpiredFailureV1,
    }),
  });
}
