import 'server-only';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  rejectMissingWorkshopActor,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

type WorkshopSessionVerifier = (
  request: Request,
  environment?: WorkshopEnvironment,
) => Promise<boolean>;

/**
 * Reads as an existing actor. Without a profile, a verified session is
 * forbidden and anything else must authenticate first.
 */
export function createWorkshopModerationReader<Transaction>(
  identity: WorkshopRequestIdentity<Transaction>,
  denials: Readonly<{ authenticationRequired: string; forbidden: string }>,
  hasVerifiedSession?: WorkshopSessionVerifier,
) {
  return function read<Result>(
    request: Request,
    environment: WorkshopEnvironment | undefined,
    callback: (actor: WorkshopActor, transaction: Transaction) => Promise<Result>,
  ): Promise<Result> {
    return runPromise(Effect.gen(function* () {
      const outcome = yield* portStep(() => identity.withExistingActor(request, callback, environment));
      if (outcome) return outcome.result;
      return yield* portStep(() => rejectMissingWorkshopActor(request, denials, environment, hasVerifiedSession));
    }));
  };
}
