import 'server-only';

import {
  WorkshopIdentityError,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  runWorkshopFailurePhase,
  runWorkshopFailurePhaseSync,
} from '@/platform/observability/server/failure-phase';
import type {
  WorkshopExistingActorOutcome,
  WorkshopIdentityMutationOutcome,
  WorkshopIdentityService,
} from './profile-service';
import type {
  WorkshopExistingProfileCallback,
  WorkshopProfileMutation,
} from './profile-persistence';
import {
  createWorkshopReadOnlyRequestIdentity,
  readWorkshopIdentityCompositionConfig,
  readWorkshopVerifiedSession,
  type WorkshopReadOnlyRequestIdentity,
} from './read-only-identity';

export {
  hasWorkshopPrimarySession,
  hasWorkshopSession,
  readWorkshopSessionKey,
} from './read-only-identity';
export type { WorkshopReadOnlyRequestIdentity } from './read-only-identity';

export type WorkshopRequestIdentity<Transaction> = Readonly<{
  readActor: (
    request: Request,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopActor | null>;
  withExistingActor: <Result>(
    request: Request,
    callback: WorkshopExistingProfileCallback<Transaction, Result>,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopExistingActorOutcome<Result> | null>;
  withMutationActor: <Result>(
    request: Request,
    mutation: WorkshopProfileMutation<Transaction, Result>,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopIdentityMutationOutcome<Result>>;
}>;

export function createWorkshopRequestIdentity<Transaction>(
  identityService: WorkshopIdentityService<Transaction>,
): WorkshopRequestIdentity<Transaction> & WorkshopReadOnlyRequestIdentity<Transaction> {
  const readOnlyIdentity = createWorkshopReadOnlyRequestIdentity(identityService);
  return Object.freeze({
    ...readOnlyIdentity,

    async withExistingActor(request, callback, environment = process.env) {
      const session = await runWorkshopFailurePhase(
        'identity_session', () => readWorkshopVerifiedSession(request, environment),
      );
      if (!session) return null;
      return identityService.withExistingActor(
        session,
        runWorkshopFailurePhaseSync(
          'identity_configuration', () => readWorkshopIdentityCompositionConfig(environment),
        ),
        callback,
      );
    },

    async withMutationActor(request, mutation, environment = process.env) {
      const session = await runWorkshopFailurePhase(
        'identity_session', () => readWorkshopVerifiedSession(request, environment),
      );
      if (!session) {
        throw new WorkshopIdentityError(
          'AUTHENTICATION_REQUIRED',
          'A verified Discord session is required for Workshop mutations',
        );
      }
      return identityService.withMutationActor(
        session,
        runWorkshopFailurePhaseSync(
          'identity_configuration', () => readWorkshopIdentityCompositionConfig(environment),
        ),
        mutation,
      );
    },
  });
}
