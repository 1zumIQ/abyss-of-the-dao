import 'server-only';

import * as Effect from 'effect/Effect';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import type { PublicationWorkflowStartTarget } from '@daoyuan/publication/domain/attempt';
import { readPendingPublicationAttempt } from '@daoyuan/publication/server/workflow-attempt';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';

import { startWorkshopWorkflow, type WorkshopWorkflowBindings } from '#workshop/provider/workflow-start';
import { createWorkshopTransactionRunner, withWorkshopDb } from '@/platform/database';

export function startCommittedPublicationWorkflow(
  target: PublicationWorkflowStartTarget,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  bindings?: WorkshopWorkflowBindings,
): Promise<void> {
  return runPromise(Effect.gen(function* () {
    const pending = yield* portStep(() => withWorkshopDb((database) => readPendingPublicationAttempt(database, target), environment));
    if (!pending) return;
    if (environment.DAOYUAN_ENVIRONMENT === 'development') {
      const [{ createWorkshopPublicationReconciliationService }, { registryPublicationHandoff }] = yield* Effect.all([
        portStep(() => import('@daoyuan/publication/server/workflow-reconciliation')),
        portStep(() => import('@daoyuan/registry/server/publication/handoff')),
      ], { concurrency: 'unbounded' });
      const publication = createWorkshopPublicationReconciliationService(
        'development',
        createWorkshopTransactionRunner(environment),
        registryPublicationHandoff,
      );
      yield* portStep(() => publication.settleTerminal({ ...pending, attemptStatus: 'pending' }, 'development_unsupported'));
      return;
    }
    yield* portStep(() => startWorkshopWorkflow({ kind: 'publication', ...pending }, bindings));
  }).pipe(
    // Any failure, thrown or raised, leaves the committed start's outcome unknown.
    failWithRecordedDefects,
    Effect.mapError((error) => new WorkshopMutationOutcomeUnknownError(error)),
  ));
}
