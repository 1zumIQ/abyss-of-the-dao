import 'server-only';

import type { WorkshopActor } from '@/modules/identity/domain';
import {
  runWorkshopFailurePhase,
  runWorkshopFailurePhaseSync,
} from '@/platform/observability/server/failure-phase';
import {
  verifiedAuthSessionSchema,
  createDiscordPublicAvatarUrl,
  type VerifiedAuthSession,
} from '@daoyuan/auth/contracts';
import { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import {
  AUTH_SESSION_PRIMARY_ONLY,
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
  readRequestSession,
} from '@daoyuan/auth/session/server';

import {
  readWorkshopIdentityKeyConfig,
  type WorkshopIdentityKeyConfig,
} from './config';
import {
  deriveDiscordSubjectKeyCandidates,
} from './identifiers';
import {
  assertAuthSessionKeyIsIndependent,
} from './key-invariants';
import type {
  WorkshopProfileLookup,
  WorkshopReadOnlyProfileCallback,
  WorkshopReadOnlyProfilePersistence,
} from './profile-persistence';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type WorkshopVerifiedSessionReader = (
  request: Request,
  environment: WorkshopEnvironment,
) => Promise<VerifiedAuthSession | null>;

export type WorkshopIdentityClock = () => Date;

export type WorkshopReadOnlyActorOutcome<Result> = Readonly<{
  actor: WorkshopActor;
  result: Result;
}>;

export type WorkshopReadOnlyIdentityService<Transaction> = Readonly<{
  readActor: (
    session: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
  ) => Promise<WorkshopActor | null>;
  withReadOnlyActor: <Result>(
    session: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
    callback: WorkshopReadOnlyProfileCallback<Transaction, Result>,
  ) => Promise<WorkshopReadOnlyActorOutcome<Result> | null>;
}>;

export type WorkshopReadOnlyRequestIdentity<Transaction> = Readonly<{
  readActor: (
    request: Request,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopActor | null>;
  withReadOnlyActor: <Result>(
    request: Request,
    callback: WorkshopReadOnlyProfileCallback<Transaction, Result>,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopReadOnlyActorOutcome<Result> | null>;
}>;

const readPrimarySession: WorkshopVerifiedSessionReader = (request, environment) => (
  readVerifiedAuthSession(request, environment, { sources: AUTH_SESSION_PRIMARY_ONLY })
);

export const readWorkshopVerifiedSession: WorkshopVerifiedSessionReader = (
  request,
  environment,
) => readVerifiedAuthSession(request, environment, {
  sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
});

export function readWorkshopIdentityCompositionConfig(
  environment: WorkshopEnvironment,
): WorkshopIdentityKeyConfig {
  const authConfig = readAuthSessionRuntimeConfig(environment);
  const identityConfig = readWorkshopIdentityKeyConfig(environment);
  assertAuthSessionKeyIsIndependent(authConfig.sessionSecret, identityConfig);
  return identityConfig;
}

export function createWorkshopIdentityLookup(
  rawSession: VerifiedAuthSession,
  config: WorkshopIdentityKeyConfig,
  now: WorkshopIdentityClock,
): Readonly<{
  session: VerifiedAuthSession;
  lookup: WorkshopProfileLookup;
}> {
  const session = verifiedAuthSessionSchema.parse(rawSession);
  return Object.freeze({
    session,
    lookup: Object.freeze({
      discordAccountId: session.principal.subject,
      candidates: deriveDiscordSubjectKeyCandidates(session.principal.subject, config),
      identitySnapshot: session.identitySnapshot,
      publicAvatarUrl: createDiscordPublicAvatarUrl(session.principal.subject, session.identitySnapshot.avatarHash),
      identitySnapshotObservedAt: new Date(session.issuedAt * 1_000),
      requestObservedAt: now(),
    }),
  });
}

export function createWorkshopReadOnlyIdentityService<Transaction>(
  persistence: WorkshopReadOnlyProfilePersistence<Transaction>,
  now: WorkshopIdentityClock = () => new Date(),
): WorkshopReadOnlyIdentityService<Transaction> {
  return Object.freeze({
    async readActor(rawSession, config) {
      const { lookup } = createWorkshopIdentityLookup(rawSession, config, now);
      const resolution = await persistence.findProfile(lookup);
      return resolution?.actor ?? null;
    },

    async withReadOnlyActor(rawSession, config, callback) {
      const { lookup } = createWorkshopIdentityLookup(rawSession, config, now);
      const outcome = await persistence.withReadOnlyProfile(lookup, callback);
      if (!outcome) return null;
      return Object.freeze({
        actor: outcome.resolution.actor,
        result: outcome.result,
      });
    },
  });
}

export function createWorkshopReadOnlyRequestIdentity<Transaction>(
  identity: WorkshopReadOnlyIdentityService<Transaction>,
): WorkshopReadOnlyRequestIdentity<Transaction> {
  return Object.freeze({
    async readActor(request, environment = process.env) {
      const session = await runWorkshopFailurePhase(
        'identity_session', () => readWorkshopVerifiedSession(request, environment),
      );
      if (!session) return null;
      return identity.readActor(
        session,
        runWorkshopFailurePhaseSync(
          'identity_configuration', () => readWorkshopIdentityCompositionConfig(environment),
        ),
      );
    },

    async withReadOnlyActor(request, callback, environment = process.env) {
      const session = await runWorkshopFailurePhase(
        'identity_session', () => readWorkshopVerifiedSession(request, environment),
      );
      if (!session) return null;
      return identity.withReadOnlyActor(
        session,
        runWorkshopFailurePhaseSync(
          'identity_configuration', () => readWorkshopIdentityCompositionConfig(environment),
        ),
        callback,
      );
    },
  });
}

/** Checks only the verified primary DaoYuan session and never provisions a profile. */
export async function hasWorkshopPrimarySession(
  request: Request,
  environment: WorkshopEnvironment = process.env,
): Promise<boolean> {
  return Boolean(await readPrimarySession(request, environment));
}

/** Uses the fixed primary-then-embed Workshop session source order. */
export async function hasWorkshopSession(
  request: Request,
  environment: WorkshopEnvironment = process.env,
): Promise<boolean> {
  return Boolean(await readWorkshopVerifiedSession(request, environment));
}

/** Returns the browser-visible authority key used to scope private RSC seeds. */
export async function readWorkshopSessionKey(
  request: Request,
  environment: WorkshopEnvironment = process.env,
): Promise<string | null> {
  const requestSession = await readRequestSession(
    request,
    readAuthSessionRuntimeConfig(environment),
    new Date(),
    AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
  );
  return requestSession?.session.sessionKey ?? null;
}
