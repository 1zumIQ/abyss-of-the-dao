import 'server-only';

import type { WorkshopActor } from '@/modules/identity/domain';
import {
  commitWorkshopProfileMutation,
} from '@/modules/identity/server/profile-persistence';
import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  deferWorkshopRegistryMetadataRequest,
} from '@/modules/registry/server/metadata-queue-publisher';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';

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
  identity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  deferRegistryRequest: (requestId: string) => void =
    deferWorkshopRegistryMetadataRequest,
) {
  return async function run<Mutation>(
    command: CommittedModerationCommand<Mutation>,
    request: Request,
    rawCommand: unknown,
    environment?: WorkshopEnvironment,
  ): Promise<Mutation> {
    const outcome = await identity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await command(actor, transaction, rawCommand),
      ),
      environment,
    );
    if (outcome.result.registryRequestId !== null) {
      deferRegistryRequest(outcome.result.registryRequestId);
    }
    return outcome.result.mutation;
  };
}
