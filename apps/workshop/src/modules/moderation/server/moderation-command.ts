import 'server-only';

import {
  hasWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  commitWorkshopProfileMutation,
} from '@/modules/identity/server/profile-persistence';
import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  deferWorkshopRegistryMetadataRequest,
} from '@/modules/registry/server/metadata-queue-publisher';
import type { z } from 'zod';

import type {
  WorkshopModerationCommandRecord,
  WorkshopModerationWriteResult,
} from './persistence';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopModerationClock = () => Date;

export type WorkshopModerationCommit<Mutation> = Readonly<{
  mutation: Mutation;
  registryRequestId: string | null;
}>;

export type WorkshopModerationCommand<Transaction, Mutation> = (
  actor: WorkshopActor,
  transaction: Transaction,
  command: unknown,
) => Promise<WorkshopModerationCommit<Mutation>>;

type WorkshopModerationCommandPolicy<Mutation, FailureCode extends string> = Readonly<{
  /** Returned to actors without moderation capability so existence stays hidden. */
  hiddenCode: FailureCode;
  integrityCode: FailureCode;
  fail: (code: FailureCode, options?: ErrorOptions) => Error;
  mutationSchema: z.ZodType<Mutation>;
  now: WorkshopModerationClock;
}>;

/**
 * Builds moderation commands that share one capability, decoding, clock and
 * persistence-result policy; each command supplies only its decoder and write.
 */
export function createWorkshopModerationCommandFactory<
  Transaction,
  Mutation,
  FailureCode extends string,
>(policy: WorkshopModerationCommandPolicy<Mutation, FailureCode>) {
  function readOccurredAt(): string {
    const value = policy.now();
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
      throw policy.fail(policy.integrityCode);
    }
    return value.toISOString();
  }

  return function command<Command>(
    decode: (command: unknown) => Command,
    persist: (
      transaction: Transaction,
      record: WorkshopModerationCommandRecord<Command>,
    ) => Promise<WorkshopModerationWriteResult<Mutation, FailureCode>>,
  ): WorkshopModerationCommand<Transaction, Mutation> {
    return async (actor, transaction, rawCommand) => {
      if (!hasWorkshopCapability(actor, 'moderate_packages')) {
        throw policy.fail(policy.hiddenCode);
      }
      const result = await persist(transaction, {
        actor,
        command: decode(rawCommand),
        createOccurredAt: readOccurredAt,
      });
      if (!result.ok) throw policy.fail(result.code, { cause: result.cause });
      return Object.freeze({
        mutation: policy.mutationSchema.parse(result.value),
        registryRequestId: result.registryRequestId,
      });
    };
  };
}

/**
 * Runs a moderation command for the request's freshly resolved actor, then
 * defers the Registry metadata request only after the transaction commits.
 */
export function createWorkshopModerationCommandRunner<Transaction>(
  identity: WorkshopRequestIdentity<Transaction>,
  deferRegistryRequest: (requestId: string) => void =
    deferWorkshopRegistryMetadataRequest,
) {
  return async function run<Mutation>(
    command: WorkshopModerationCommand<Transaction, Mutation>,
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
