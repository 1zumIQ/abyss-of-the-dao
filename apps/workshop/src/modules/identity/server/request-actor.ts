import 'server-only';

import {
  WorkshopIdentityError,
  type WorkshopActor,
} from '@/modules/identity/domain';
import { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import type { VerifiedAuthSession } from '@daoyuan/auth/contracts';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import {
  AUTH_SESSION_PRIMARY_ONLY,
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
  readRequestSession,
} from '@daoyuan/auth/session/server';

import {
  assertAuthSessionKeyIsIndependent,
} from './key-invariants';
import {
  readWorkshopIdentityKeyConfig,
  type WorkshopIdentityKeyConfig,
} from './config';
import type {
  WorkshopExistingActorOutcome,
  WorkshopIdentityMutationOutcome,
  WorkshopIdentityService,
  WorkshopReadOnlyActorOutcome,
} from './profile-service';
import type {
  WorkshopExistingProfileCallback,
  WorkshopProfileMutation,
  WorkshopReadOnlyProfileCallback,
} from './profile-persistence';

type WorkshopVerifiedSessionReader = (
  request: Request,
  environment: Readonly<Record<string, string | undefined>>,
) => Promise<VerifiedAuthSession | null>;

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

export type WorkshopReadOnlyRequestIdentity<Transaction> =
  WorkshopRequestIdentity<Transaction> & Readonly<{
    withReadOnlyActor: <Result>(
      request: Request,
      callback: WorkshopReadOnlyProfileCallback<Transaction, Result>,
      environment?: Readonly<Record<string, string | undefined>>,
    ) => Promise<WorkshopReadOnlyActorOutcome<Result> | null>;
  }>;

const readPrimarySession: WorkshopVerifiedSessionReader = (request, environment) => (
  readVerifiedAuthSession(request, environment, { sources: AUTH_SESSION_PRIMARY_ONLY })
);

const readWorkshopSession: WorkshopVerifiedSessionReader = (request, environment) => (
  readVerifiedAuthSession(request, environment, {
    sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
  })
);

/** Checks only the verified primary DaoYuan session and never provisions a Workshop profile. */
export async function hasWorkshopPrimarySession(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<boolean> {
  return Boolean(await readPrimarySession(request, environment));
}

/**
 * Checks the fixed Workshop Cookie source order without provisioning a
 * Workshop profile. A valid primary session always wins over embed fallback.
 */
export async function hasWorkshopSession(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<boolean> {
  return Boolean(await readWorkshopSession(request, environment));
}

/**
 * Returns the browser-visible authority identifier for private RSC data.
 * The value is used only to prevent a server seed from crossing an account
 * change; it is already part of the authenticated browser session response.
 */
export async function readWorkshopSessionKey(
  request: Request,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<string | null> {
  const requestSession = await readRequestSession(
    request,
    readAuthSessionRuntimeConfig(environment),
    new Date(),
    AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
  );
  return requestSession?.session.sessionKey ?? null;
}

function readVerifiedCompositionConfig(
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopIdentityKeyConfig {
  const authConfig = readAuthSessionRuntimeConfig(environment);
  const identityConfig = readWorkshopIdentityKeyConfig(environment);
  assertAuthSessionKeyIsIndependent(authConfig.sessionSecret, identityConfig);
  return identityConfig;
}

export function createWorkshopRequestIdentity<Transaction>(
  identityService: WorkshopIdentityService<Transaction>,
): WorkshopReadOnlyRequestIdentity<Transaction> {
  return Object.freeze({
    async readActor(request, environment = process.env) {
      const session = await readWorkshopSession(request, environment);
      if (!session) return null;
      return identityService.readActor(session, readVerifiedCompositionConfig(environment));
    },

    async withReadOnlyActor(request, callback, environment = process.env) {
      const session = await readWorkshopSession(request, environment);
      if (!session) return null;
      return identityService.withReadOnlyActor(
        session,
        readVerifiedCompositionConfig(environment),
        callback,
      );
    },

    async withExistingActor(request, callback, environment = process.env) {
      const session = await readWorkshopSession(request, environment);
      if (!session) return null;
      return identityService.withExistingActor(
        session,
        readVerifiedCompositionConfig(environment),
        callback,
      );
    },

    async withMutationActor(request, mutation, environment = process.env) {
      const session = await readWorkshopSession(request, environment);
      if (!session) {
        throw new WorkshopIdentityError(
          'AUTHENTICATION_REQUIRED',
          'A verified Discord session is required for Workshop mutations',
        );
      }
      return identityService.withMutationActor(
        session,
        readVerifiedCompositionConfig(environment),
        mutation,
      );
    },
  });
}
