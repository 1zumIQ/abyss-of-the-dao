import 'server-only';

import { and, asc, eq, exists, lte, sql } from 'drizzle-orm';

import type { WorkshopDatabaseExecutor, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { runWorkshopTransaction } from '@daoyuan/database/workshop/server';
import {
  WORKSHOP_PUBLICATION_MAX_RECOVERY_RESTARTS,
  workshopPublicationAttempts,
  workshopRegistryPublicationRequests,
  workshopReleasePublications,
} from '@daoyuan/database/workshop/schema';
import {
  publicationAttemptLeaseExpiredFailureV1,
  publicationWorkflowFailureRecordSchemaV1,
  type WorkshopRegistryPublicationRecoveryService,
} from '@daoyuan/publication/domain';

const RECOVERY_COOLDOWN_MINUTES = 5;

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
  const rows = await transaction.select().from(workshopPublicationAttempts).where(eq(
    workshopPublicationAttempts.attemptId,
    attemptId,
  )).limit(1);
  return rows[0] ?? null;
}

async function readCandidate(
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
    || publication.activeWorkflowRunId === null
    || publication.leaseExpiresAt === null
    || attempt?.status !== 'running'
    || attempt.releasePublicationId !== head.releasePublicationId
    || attempt.workflowRunId !== publication.activeWorkflowRunId
    || attempt.generation !== publication.leaseGeneration
    || attempt.leaseExpiresAt === null
  ) return inconsistent;
  const [clock] = await transaction.select({
    currentTime: sql<Date>`statement_timestamp()`,
  }).from(workshopRegistryPublicationRequests).where(eq(
    workshopRegistryPublicationRequests.requestId,
    head.requestId,
  )).limit(1);
  if (clock === undefined) throw new Error('Workshop database clock is unavailable');
  if (
    publication.leaseExpiresAt > clock.currentTime
    || attempt.leaseExpiresAt > clock.currentTime
  ) return null;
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

export function readExpiredPublicationWorkflowHead(
  transaction: WorkshopDatabaseTransaction,
  environment: 'preview' | 'production',
): Promise<ExpiredPublicationWorkflowHead | null> {
  return readCandidate(transaction, environment);
}

export async function claimExpiredPublicationWorkflow(
  transaction: WorkshopDatabaseTransaction,
  environment: 'preview' | 'production',
  expected: ExpiredPublicationWorkflow,
): Promise<'claimed' | 'cooldown' | 'settle_exhausted' | 'lost'> {
  const current = await readCandidate(transaction, environment);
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
        eq(workshopReleasePublications.activeWorkflowRunId, current.workflowRunId),
        eq(workshopReleasePublications.leaseGeneration, current.generation),
        lte(workshopReleasePublications.leaseExpiresAt, sql`statement_timestamp()`),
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

/**
 * The run's database lease expired without a successor, so the neutral lease
 * expiry is the only domain fact; the provider's terminal cause is not one.
 */
function exhaustedPublicationFailureRecord(candidate: ExpiredPublicationWorkflow) {
  return publicationWorkflowFailureRecordSchemaV1.parse({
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
    failure: publicationAttemptLeaseExpiredFailureV1,
  });
}

export function createWorkshopPublicationRecoveryService(
  environment: 'preview' | 'production',
  execute: WorkshopDatabaseExecutor,
) {
  const databaseEnvironment = { DAOYUAN_ENVIRONMENT: environment };
  return Object.freeze({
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
    ) => registry.settleExhaustedReleaseExecution(
      exhaustedPublicationFailureRecord(candidate),
    ),
  });
}
