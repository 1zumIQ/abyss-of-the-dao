import 'server-only';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  rejectMissingWorkshopActor,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';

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
  return async function read<Result>(
    request: Request,
    environment: WorkshopEnvironment | undefined,
    callback: (actor: WorkshopActor, transaction: Transaction) => Promise<Result>,
  ): Promise<Result> {
    const outcome = await identity.withExistingActor(request, callback, environment);
    if (outcome) return outcome.result;
    return rejectMissingWorkshopActor(request, denials, environment, hasVerifiedSession);
  };
}
