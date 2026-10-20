import 'server-only';

import {
  WorkshopIdentityError,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  hasWorkshopSession,
  type WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopModerationSessionVerifier = (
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
  hasVerifiedSession: WorkshopModerationSessionVerifier = hasWorkshopSession,
) {
  return async function read<Result>(
    request: Request,
    environment: WorkshopEnvironment | undefined,
    callback: (actor: WorkshopActor, transaction: Transaction) => Promise<Result>,
  ): Promise<Result> {
    const outcome = await identity.withExistingActor(request, callback, environment);
    if (outcome) return outcome.result;
    if (await hasVerifiedSession(request, environment)) {
      throw new WorkshopIdentityError('FORBIDDEN', denials.forbidden);
    }
    throw new WorkshopIdentityError(
      'AUTHENTICATION_REQUIRED',
      denials.authenticationRequired,
    );
  };
}
