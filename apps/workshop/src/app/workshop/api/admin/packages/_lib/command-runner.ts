import 'server-only';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  runCommittedCallerLockedWorkshopMutation,
  type WorkshopCallerLockedRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  deferWorkshopRegistryMetadataRequest,
} from '@/platform/registry/metadata-queue-publisher';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

/** Any moderation command that reports its post-commit Registry request. */
type CommittedModerationCommand<Mutation> = (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: unknown,
) => Promise<Readonly<{ mutation: Mutation; registryRequestId: string | null }>>;

/**
 * Runs a moderation command for the request's freshly resolved actor, then
 * defers the Registry metadata request only after the transaction commits.
 */
export function createWorkshopModerationCommandRunner(
  identity: WorkshopCallerLockedRequestIdentity<WorkshopDatabaseTransaction>,
  deferRegistryRequest: (requestId: string) => void =
    deferWorkshopRegistryMetadataRequest,
) {
  return function run<Mutation>(
    command: CommittedModerationCommand<Mutation>,
    request: Request,
    rawCommand: unknown,
    environment?: WorkshopEnvironment,
  ): Promise<Mutation> {
    return runPromise(Effect.gen(function* () {
      const committed = yield* portStep(() => runCommittedCallerLockedWorkshopMutation(
        identity,
        request,
        (actor, transaction) => command(actor, transaction, rawCommand),
        environment,
      ));
      if (committed.registryRequestId !== null) {
        deferRegistryRequest(committed.registryRequestId);
      }
      return committed.mutation;
    }));
  };
}
