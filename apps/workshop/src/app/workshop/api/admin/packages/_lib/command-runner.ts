import 'server-only';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  runCommittedWorkshopMutation,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  deferWorkshopRegistryMetadataRequest,
} from '@/modules/registry/server/metadata-queue-publisher';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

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
    const committed = await runCommittedWorkshopMutation(
      identity,
      request,
      (actor, transaction) => command(actor, transaction, rawCommand),
      environment,
    );
    if (committed.registryRequestId !== null) {
      deferRegistryRequest(committed.registryRequestId);
    }
    return committed.mutation;
  };
}
