import 'server-only';

import {
  WorkshopIdentityError,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import { runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import type { VerifiedAuthSession } from '@daoyuan/auth/contracts';
import { createDiscordPublicAvatarUrl } from '@daoyuan/schema/discord-avatar';
import { readVerifiedAuthSessionContext } from '@daoyuan/auth/server/principal';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import {
  AUTH_SESSION_PRIMARY_ONLY,
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
} from '@daoyuan/auth/session/server';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep, settledPortStep } from '@daoyuan/effect-kit/ports';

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
import { verifyWorkshopOperatorBearer } from './operator-credential';
import type { WorkshopOperatorReadOnlyActors } from './operator-profile';
import type {
  WorkshopProfileLookup,
  WorkshopReadOnlyActorOutcome,
  WorkshopReadOnlyProfileCallback,
  WorkshopReadOnlyProfilePersistence,
} from './profile-persistence';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
export type WorkshopRequestAdmission = (
  request: Request,
  credential: Readonly<{ kind: 'discord' | 'operator'; subject: string }>,
  environment: WorkshopEnvironment,
) => Promise<void>;

export type WorkshopIdentityClock = () => Date;

const systemClock: WorkshopIdentityClock = () => new Date();

export type { WorkshopReadOnlyActorOutcome } from './profile-persistence';

export type WorkshopReadOnlyIdentityService<Transaction> = Readonly<{
  readActor: (
    session: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
    signal?: AbortSignal,
  ) => Promise<WorkshopActor | null>;
  withReadOnlyActor: <Result>(
    session: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
    callback: WorkshopReadOnlyProfileCallback<Transaction, Result>,
    signal?: AbortSignal,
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

// The actor, presence check and RSC scope key must agree on the same verified cookie.
type SessionRead = ReturnType<typeof readVerifiedAuthSessionContext>;
const sessionReads = new WeakMap<Request, {
  environment: WorkshopEnvironment;
  primary?: SessionRead;
  fallback?: SessionRead;
}>();

/** Verifies the request's session cookie at the clock's time; the first read of a request is the one every later read shares. */
function readWorkshopVerifiedSession(
  request: Request,
  environment: WorkshopEnvironment,
  now: WorkshopIdentityClock,
  primaryOnly = false,
): SessionRead {
  let reads = sessionReads.get(request);
  if (reads?.environment !== environment) {
    reads = { environment };
    sessionReads.set(request, reads);
  }
  if (primaryOnly) {
    const fallback = reads.fallback;
    return reads.primary ??= fallback
      ? runPromise(Effect.map(
        awaitPort(fallback),
        (verified) => verified?.source === 'primary' ? verified : null,
      ))
      : readVerifiedAuthSessionContext(request, environment, { sources: AUTH_SESSION_PRIMARY_ONLY, now: now() });
  }
  const primary = reads.primary;
  return reads.fallback ??= primary
    ? runPromise(Effect.flatMap(
      awaitPort(primary),
      (verified) => verified
        ? Effect.succeed(verified)
        : portStep(() => readVerifiedAuthSessionContext(request, environment, { sources: ['embed'], now: now() })),
    ))
    : readVerifiedAuthSessionContext(request, environment, { sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK, now: now() });
}

export function readWorkshopIdentityCompositionConfig(
  environment: WorkshopEnvironment,
): WorkshopIdentityKeyConfig {
  const authConfig = readAuthSessionRuntimeConfig(environment);
  const identityConfig = readWorkshopIdentityKeyConfig(environment);
  assertAuthSessionKeyIsIndependent(authConfig.sessionSecret, identityConfig);
  return identityConfig;
}

export function createWorkshopIdentityLookup(
  session: VerifiedAuthSession,
  config: WorkshopIdentityKeyConfig,
  now: WorkshopIdentityClock,
): Readonly<{
  session: VerifiedAuthSession;
  lookup: WorkshopProfileLookup;
}> {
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
    readActor(rawSession, config, signal) {
      return runPromise(Effect.gen(function* () {
        const { lookup } = createWorkshopIdentityLookup(rawSession, config, now);
        const resolution = yield* settledPortStep((stop) => persistence.findProfile(lookup, stop));
        return resolution?.actor ?? null;
      }), { signal });
    },

    withReadOnlyActor(rawSession, config, callback, signal) {
      return runPromise(Effect.gen(function* () {
        const { lookup } = createWorkshopIdentityLookup(rawSession, config, now);
        const outcome = yield* settledPortStep((stop) => persistence.withReadOnlyProfile(lookup, callback, stop));
        if (!outcome) return null;
        return Object.freeze({
          actor: outcome.resolution.actor,
          result: outcome.result,
        });
      }), { signal });
    },
  });
}

/**
 * Resolves a request's operator Bearer credential. Returns null when it carries
 * none, so the caller continues with the Discord session. A presented but
 * unverified Bearer credential never falls back to cookies; neither does a
 * verified one on an identity composed without operator actors.
 */
function readWorkshopOperatorRequest<Operators>(
  request: Request,
  environment: WorkshopEnvironment,
  operators: Operators | undefined,
): Readonly<{ profileId: string; operators: Operators }> | null {
  const verification = verifyWorkshopOperatorBearer(request, environment);
  if (verification.kind === 'absent') return null;
  if (verification.kind === 'rejected' || operators === undefined) {
    throw new WorkshopIdentityError(
      'AUTHENTICATION_REQUIRED',
      'A valid Workshop operator Bearer token is required',
    );
  }
  return Object.freeze({ profileId: verification.profileId, operators });
}

export function resolveWorkshopRequestIdentity<Operators>(
  request: Request,
  environment: WorkshopEnvironment,
  operators: Operators | undefined,
  admit?: WorkshopRequestAdmission,
  now: WorkshopIdentityClock = systemClock,
) {
  return Effect.gen(function* () {
    const operator = readWorkshopOperatorRequest(request, environment, operators);
    if (operator) {
      if (admit) yield* portStep(() => admit(request, { kind: 'operator', subject: operator.profileId }, environment));
      return { kind: 'operator', ...operator } as const;
    }
    const verified = yield* portStep(() => readWorkshopVerifiedSession(request, environment, now)).pipe(
      withFailurePhase('identity_session'),
    );
    if (!verified) return null;
    const { session } = verified;
    if (admit) yield* portStep(() => admit(request, { kind: 'discord', subject: session.principal.subject }, environment));
    return {
      kind: 'discord',
      session,
      config: runFailurePhaseSync(
        'identity_configuration', () => readWorkshopIdentityCompositionConfig(environment),
      ),
    } as const;
  });
}

export function createWorkshopReadOnlyRequestIdentity<Transaction>(
  identity: WorkshopReadOnlyIdentityService<Transaction>,
  operators?: WorkshopOperatorReadOnlyActors<Transaction>,
  admit?: WorkshopRequestAdmission,
  now: WorkshopIdentityClock = systemClock,
): WorkshopReadOnlyRequestIdentity<Transaction> {
  return Object.freeze({
    // A cancelled request interrupts the read: the actor port's transaction
    // rolls back once its callback settles, and the call rejects.
    readActor(request, environment = process.env) {
      return runPromise(Effect.gen(function* () {
        const actor = yield* resolveWorkshopRequestIdentity(request, environment, operators, admit, now);
        if (!actor) return null;
        return yield* settledPortStep((signal) => actor.kind === 'operator'
          ? actor.operators.readActor(actor.profileId, signal)
          : identity.readActor(actor.session, actor.config, signal));
      }), { signal: request.signal });
    },

    withReadOnlyActor(request, callback, environment = process.env) {
      return runPromise(Effect.gen(function* () {
        const actor = yield* resolveWorkshopRequestIdentity(request, environment, operators, admit, now);
        if (!actor) return null;
        return yield* settledPortStep((signal) => actor.kind === 'operator'
          ? actor.operators.withReadOnlyActor(actor.profileId, callback, signal)
          : identity.withReadOnlyActor(actor.session, actor.config, callback, signal));
      }), { signal: request.signal });
    },
  });
}

/** Checks only the verified primary DaoYuan session and never provisions a profile. */
export function hasWorkshopPrimarySession(
  request: Request,
  environment: WorkshopEnvironment = process.env,
  now: WorkshopIdentityClock = systemClock,
): Promise<boolean> {
  return runPromise(Effect.map(
    portStep(() => readWorkshopVerifiedSession(request, environment, now, true)),
    Boolean,
  ));
}

/** Uses the fixed primary-then-embed Workshop session source order. */
export function hasWorkshopSession(
  request: Request,
  environment: WorkshopEnvironment = process.env,
  now: WorkshopIdentityClock = systemClock,
): Promise<boolean> {
  return runPromise(Effect.map(
    portStep(() => readWorkshopVerifiedSession(request, environment, now)),
    Boolean,
  ));
}

/** Returns the browser-visible authority key used to scope private RSC seeds. */
export function readWorkshopSessionKey(
  request: Request,
  environment: WorkshopEnvironment = process.env,
  now: WorkshopIdentityClock = systemClock,
): Promise<string | null> {
  return runPromise(Effect.map(
    portStep(() => readWorkshopVerifiedSession(request, environment, now)),
    (verified) => verified?.sessionKey ?? null,
  ));
}
