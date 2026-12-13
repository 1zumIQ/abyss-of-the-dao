import 'server-only';

import {
  hasWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { z } from 'zod';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type {
  WorkshopModerationCommandRecord,
  WorkshopModerationWriteResult,
} from './persistence';

type WorkshopModerationCommit<Mutation> = Readonly<{
  mutation: Mutation;
  registryRequestId: string | null;
}>;

/**
 * Overrides the Drizzle adapter and system clock a moderation command writes
 * with. Only the Drizzle integration tests pass these; routes use the defaults.
 */
type WorkshopModerationCommandOptions<Persistence> = Readonly<{
  persistence?: Persistence;
  now?: () => Date;
}>;

export type WorkshopModerationCommand<Transaction, Mutation, Persistence> = (
  actor: WorkshopActor,
  transaction: Transaction,
  command: unknown,
  options?: WorkshopModerationCommandOptions<Persistence>,
) => Promise<WorkshopModerationCommit<Mutation>>;

type WorkshopModerationCommandPolicy<
  Persistence,
  Mutation,
  FailureCode extends string,
> = Readonly<{
  /** Returned to actors without moderation capability so existence stays hidden. */
  hiddenCode: FailureCode;
  integrityCode: FailureCode;
  fail: (code: FailureCode, options?: ErrorOptions) => Error;
  mutationSchema: z.ZodType<Mutation>;
  persistence: Persistence;
}>;

/**
 * Builds moderation commands that share one capability, decoding, clock and
 * persistence-result policy; each command supplies only its decoder and write.
 */
export function createWorkshopModerationCommandFactory<
  Transaction,
  Persistence,
  Mutation,
  FailureCode extends string,
>(policy: WorkshopModerationCommandPolicy<Persistence, Mutation, FailureCode>) {
  function readOccurredAt(now: () => Date): string {
    const value = now();
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
      throw policy.fail(policy.integrityCode);
    }
    return value.toISOString();
  }

  return function command<Command>(
    decode: (command: unknown) => Command,
    persist: (
      persistence: Persistence,
      transaction: Transaction,
      record: WorkshopModerationCommandRecord<Command>,
    ) => Promise<WorkshopModerationWriteResult<Mutation, FailureCode>>,
  ): WorkshopModerationCommand<Transaction, Mutation, Persistence> {
    return (actor, transaction, rawCommand, options = {}) => runPromise(Effect.gen(function* () {
      if (!hasWorkshopCapability(actor, 'moderate_packages')) {
        throw policy.fail(policy.hiddenCode);
      }
      const now = options.now ?? (() => new Date());
      const persistence = options.persistence ?? policy.persistence;
      const result = yield* awaitPort(persist(persistence, transaction, {
        actor,
        command: decode(rawCommand),
        createOccurredAt: () => readOccurredAt(now),
      }));
      if (!result.ok) throw policy.fail(result.code, { cause: result.cause });
      return Object.freeze({
        mutation: policy.mutationSchema.parse(result.value),
        registryRequestId: result.registryRequestId,
      });
    }));
  };
}
