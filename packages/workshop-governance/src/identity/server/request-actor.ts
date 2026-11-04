import 'server-only';

import {
  WorkshopIdentityError,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import { runFailurePhase, runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import type {
  WorkshopExistingActorOutcome,
  WorkshopIdentityMutationOutcome,
  WorkshopIdentityService,
} from './profile-service';
import { verifyWorkshopOperatorBearer } from './operator-credential';
import type { WorkshopOperatorActors } from './operator-profile';
import {
  commitWorkshopProfileMutation,
  type WorkshopExistingProfileCallback,
  type WorkshopProfileMutation,
} from './profile-persistence';
import {
  createWorkshopReadOnlyRequestIdentity,
  hasWorkshopSession,
  readWorkshopIdentityCompositionConfig,
  readWorkshopOperatorRequest,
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

export type WorkshopCallerLockedRequestIdentity<Transaction> = Readonly<{
  /** See WorkshopProfilePersistence.withCallerLockedMutationProfile. */
  withCallerLockedMutationActor: <Result>(
    request: Request,
    mutation: WorkshopProfileMutation<Transaction, Result>,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopIdentityMutationOutcome<Result>>;
}>;

/**
 * A request carrying the verified operator Bearer token acts as the configured
 * operator Profile (see WorkshopOperatorActors); any other request uses its
 * verified Discord session.
 */
export function createWorkshopRequestIdentity<Transaction>(
  identityService: WorkshopIdentityService<Transaction>,
  operators?: WorkshopOperatorActors<Transaction>,
): WorkshopRequestIdentity<Transaction>
  & WorkshopCallerLockedRequestIdentity<Transaction>
  & WorkshopReadOnlyRequestIdentity<Transaction> {
  const readOnlyIdentity = createWorkshopReadOnlyRequestIdentity(identityService, operators);
  async function readMutationSession(
    request: Request,
    environment: Readonly<Record<string, string | undefined>>,
  ) {
    const session = await runFailurePhase(
      'identity_session', () => readWorkshopVerifiedSession(request, environment),
    );
    if (!session) {
      throw new WorkshopIdentityError(
        'AUTHENTICATION_REQUIRED',
        'A verified Discord session is required for Workshop mutations',
      );
    }
    return session;
  }
  return Object.freeze({
    ...readOnlyIdentity,

    async withExistingActor(request, callback, environment = process.env) {
      const operator = readWorkshopOperatorRequest(request, environment, operators);
      if (operator) {
        return operator.operators.withExistingActor(operator.profileId, callback);
      }
      const session = await runFailurePhase(
        'identity_session', () => readWorkshopVerifiedSession(request, environment),
      );
      if (!session) return null;
      return identityService.withExistingActor(
        session,
        runFailurePhaseSync(
          'identity_configuration', () => readWorkshopIdentityCompositionConfig(environment),
        ),
        callback,
      );
    },

    async withMutationActor(request, mutation, environment = process.env) {
      const operator = readWorkshopOperatorRequest(request, environment, operators);
      if (operator) {
        return operator.operators.withMutationActor(operator.profileId, mutation);
      }
      const session = await readMutationSession(request, environment);
      return identityService.withMutationActor(
        session,
        runFailurePhaseSync(
          'identity_configuration', () => readWorkshopIdentityCompositionConfig(environment),
        ),
        mutation,
      );
    },

    async withCallerLockedMutationActor(request, mutation, environment = process.env) {
      const operator = readWorkshopOperatorRequest(request, environment, operators);
      if (operator) {
        return operator.operators.withCallerLockedMutationActor(operator.profileId, mutation);
      }
      const session = await readMutationSession(request, environment);
      return identityService.withCallerLockedMutationActor(
        session,
        runFailurePhaseSync(
          'identity_configuration', () => readWorkshopIdentityCompositionConfig(environment),
        ),
        mutation,
      );
    },
  });
}

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

/**
 * Runs one mutation as the request's (lazily provisioned) actor and commits
 * its result; a thrown error rolls the transaction back.
 */
export async function runCommittedWorkshopMutation<Transaction, Result>(
  identity: Pick<WorkshopRequestIdentity<Transaction>, 'withMutationActor'>,
  request: Request,
  mutation: (actor: WorkshopActor, transaction: Transaction) => Promise<Result>,
  environment?: WorkshopEnvironment,
): Promise<Result> {
  const outcome = await identity.withMutationActor(
    request,
    async (actor, transaction) => commitWorkshopProfileMutation(
      await mutation(actor, transaction),
    ),
    environment,
  );
  return outcome.result;
}

/**
 * Commits a mutation that takes the actor's Profile lock itself. See
 * WorkshopProfilePersistence.withCallerLockedMutationProfile.
 */
export async function runCommittedCallerLockedWorkshopMutation<Transaction, Result>(
  identity: WorkshopCallerLockedRequestIdentity<Transaction>,
  request: Request,
  mutation: (actor: WorkshopActor, transaction: Transaction) => Promise<Result>,
  environment?: WorkshopEnvironment,
): Promise<Result> {
  const outcome = await identity.withCallerLockedMutationActor(
    request,
    async (actor, transaction) => commitWorkshopProfileMutation(
      await mutation(actor, transaction),
    ),
    environment,
  );
  return outcome.result;
}

/**
 * Rejects a request that resolved no Workshop actor: a verified operator token
 * or session without a usable profile is forbidden, anything else must sign in
 * first. A presented but unverified Bearer token never falls back to cookies.
 */
export async function rejectMissingWorkshopActor(
  request: Request,
  denials: Readonly<{ authenticationRequired: string; forbidden: string }>,
  environment?: WorkshopEnvironment,
  hasSession: (
    request: Request,
    environment?: WorkshopEnvironment,
  ) => Promise<boolean> = hasWorkshopSession,
): Promise<never> {
  const operator = verifyWorkshopOperatorBearer(request, environment ?? process.env);
  if (operator.kind === 'verified') {
    throw new WorkshopIdentityError('FORBIDDEN', denials.forbidden);
  }
  if (operator.kind === 'absent' && await hasSession(request, environment)) {
    throw new WorkshopIdentityError('FORBIDDEN', denials.forbidden);
  }
  throw new WorkshopIdentityError('AUTHENTICATION_REQUIRED', denials.authenticationRequired);
}
