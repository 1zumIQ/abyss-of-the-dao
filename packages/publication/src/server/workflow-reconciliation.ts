import 'server-only';

import { and, asc, eq, or, sql } from 'drizzle-orm';

import {
  workshopPackageReleases,
  workshopPublicationAttempts,
  workshopReleasePublications,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import type { PublicationFailureV1 } from '@daoyuan/publication/domain/shared';
import { settleLockedAttemptFailure } from './drizzle-persistence/attempt-lifecycle';
import { lockAttempt, lockPublicationState } from './drizzle-persistence/shared';
import type { WorkshopPublicationTransactionRunner } from './persistence';
import type { PublicationRegistryHandoff } from './registry-handoff';
import { pendingPublicationAttemptCondition } from './workflow-attempt';

type PublicationEnvironment = 'development' | 'preview' | 'production';

export type UnsettledPublicationWorkflow = Readonly<{
  releasePublicationId: string;
  attemptId: string;
  attemptStatus: 'pending' | 'running';
}>;

export type PublicationWorkflowSettlement = 'settled' | 'stale' | 'handed_off';

async function listUnsettled(
  transaction: WorkshopDatabaseTransaction,
  environment: PublicationEnvironment,
  registryHandoff: PublicationRegistryHandoff,
): Promise<readonly UnsettledPublicationWorkflow[]> {
  const attempts = await transaction.select({
    releasePublicationId: workshopPublicationAttempts.releasePublicationId,
    attemptId: workshopPublicationAttempts.attemptId,
    attemptStatus: workshopPublicationAttempts.status,
  }).from(workshopPublicationAttempts).innerJoin(
    workshopReleasePublications,
    eq(workshopReleasePublications.releasePublicationId, workshopPublicationAttempts.releasePublicationId),
  ).where(and(
    sql`${workshopReleasePublications.inputEnvelope} -> 'data' ->> 'environment' = ${environment}`,
    registryHandoff.notHandedOff(transaction, workshopReleasePublications.releasePublicationId),
    or(
      pendingPublicationAttemptCondition,
      and(
        eq(workshopPublicationAttempts.status, 'running'),
        eq(workshopReleasePublications.status, 'running'),
        eq(workshopReleasePublications.activeAttemptId, workshopPublicationAttempts.attemptId),
      ),
    ),
  )).orderBy(asc(workshopPublicationAttempts.createdAt), asc(workshopPublicationAttempts.attemptId));
  return attempts.filter(
    (attempt): attempt is UnsettledPublicationWorkflow =>
      attempt.attemptStatus === 'pending' || attempt.attemptStatus === 'running',
  );
}

async function settleTerminal(
  transaction: WorkshopDatabaseTransaction,
  candidate: UnsettledPublicationWorkflow,
  reason: 'provider_terminal' | 'development_unsupported',
  registryHandoff: PublicationRegistryHandoff,
): Promise<PublicationWorkflowSettlement> {
  const publication = await lockPublicationState(transaction, candidate.releasePublicationId);
  if (!publication) return 'stale';
  const attempt = await lockAttempt(transaction, candidate.releasePublicationId, candidate.attemptId);
  if (
    !attempt
    || attempt.status !== candidate.attemptStatus
    || (attempt.status === 'running'
      ? publication.status !== 'running' || publication.activeAttemptId !== attempt.attemptId
      : publication.activeAttemptId !== null
        || (publication.status !== 'pending' && publication.status !== 'failed'))
    || (reason === 'development_unsupported' && attempt.status !== 'pending')
  ) return 'stale';

  // Handoff also takes the publication row lock. If it committed while status
  // was read from the provider, the Registry Queue now owns settlement.
  if (await registryHandoff.readRequestId(transaction, candidate.releasePublicationId)) {
    return 'handed_off';
  }

  const [release] = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
  }).from(workshopPackageReleases)
    .where(eq(workshopPackageReleases.releasePublicationId, candidate.releasePublicationId));
  if (release) return 'handed_off';

  const failure: PublicationFailureV1 = reason === 'development_unsupported'
    ? {
        code: 'PUBLICATION_DEVELOPMENT_WORKFLOW_UNSUPPORTED',
        classification: 'workflow_start',
        retryable: true,
        safeMessage: 'Start publication from the deployed Preview Workshop; Development does not run publication Workflows',
      }
    : {
        code: 'PUBLICATION_WORKFLOW_TERMINATED_UNSETTLED',
        classification: attempt.status === 'pending' ? 'workflow_start' : 'infrastructure',
        retryable: true,
        safeMessage: 'The publication Workflow ended before settling the attempt',
      };
  const settled = await settleLockedAttemptFailure(
    transaction,
    { ...attempt, status: candidate.attemptStatus },
    failure,
  );
  return settled.ok ? 'settled' : 'stale';
}

export function createWorkshopPublicationReconciliationService(
  environment: PublicationEnvironment,
  runTransaction: WorkshopPublicationTransactionRunner<WorkshopDatabaseTransaction>,
  registryHandoff: PublicationRegistryHandoff,
) {
  return Object.freeze({
    listUnsettled: () => environment === 'development'
      ? Promise.resolve([])
      : runTransaction(transaction => listUnsettled(transaction, environment, registryHandoff)),
    /** Call only after observing provider termination or a definitive local start rejection. */
    settleTerminal: (
      candidate: UnsettledPublicationWorkflow,
      reason: 'provider_terminal' | 'development_unsupported' = 'provider_terminal',
    ) => (environment === 'development') === (reason === 'development_unsupported')
      ? runTransaction(transaction => settleTerminal(transaction, candidate, reason, registryHandoff))
      : Promise.resolve('stale' as const),
  });
}
