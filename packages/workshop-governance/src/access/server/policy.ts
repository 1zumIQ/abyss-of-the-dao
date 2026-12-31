import 'server-only';

import type { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import {
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
} from '@daoyuan/auth/session/server';
import {
  readWorkshopRuntimeEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';
import type {
  WorkshopAccessFlagProvider,
} from './provider';
import { reportWorkshopFailureId } from '@daoyuan/workshop-observability/server/reporter';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import * as Result from 'effect/Result';

type VerifiedSession = Awaited<ReturnType<typeof readVerifiedAuthSession>>;

export type WorkshopAccessResult =
  | Readonly<{ kind: 'allowed'; source: 'development' }>
  | Readonly<{
      kind: 'allowed';
      source: 'access-flag';
      /**
       * The session this check verified (null for an admitted anonymous
       * request), so a caller that also authenticates the request reuses it.
       */
      session: VerifiedSession;
    }>
  | Readonly<{ kind: 'unauthenticated' }>
  | Readonly<{ kind: 'denied' }>
  | Readonly<{
      kind: 'unavailable';
      reason: 'deployment-environment' | 'session' | 'flags';
      /** The reported failure, when a reporter produced one, for the 503 header. */
      failureId?: string;
    }>;

type WorkshopAccessDependencies = Readonly<{
  readSession: typeof readVerifiedAuthSession;
  accessProvider: WorkshopAccessFlagProvider;
}>;

const ALLOWED_IN_DEVELOPMENT = Object.freeze({
  kind: 'allowed',
  source: 'development',
} as const);
const UNAUTHENTICATED = Object.freeze({ kind: 'unauthenticated' } as const);
const DENIED = Object.freeze({ kind: 'denied' } as const);

function unavailable(
  request: Request,
  reason: Extract<WorkshopAccessResult, { kind: 'unavailable' }>['reason'],
  cause?: unknown,
): WorkshopAccessResult {
  const failureId = reportWorkshopFailureId(
    new Error('Workshop access check failed', cause === undefined ? undefined : { cause }),
    {
      boundary: 'http', subsystem: 'identity', operation: 'check_workshop_access',
      httpStatus: 503, routeType: 'proxy', retryable: true,
      errorProjection: { kind: 'WorkshopAccessUnavailable', reason },
    },
    request,
  );
  return Object.freeze(failureId === undefined
    ? { kind: 'unavailable', reason }
    : { kind: 'unavailable', reason, failureId });
}

export type WorkshopAccessPolicy = ReturnType<typeof createWorkshopAccessPolicy>;

export function createWorkshopAccessPolicy(
  dependencies: WorkshopAccessDependencies,
) {
  const readAccess = Effect.fn('governance.read-workshop-access')(function* (
    request: Request,
    environment: Readonly<Record<string, string | undefined>>,
    options: Readonly<{ allowAnonymous?: boolean }>,
  ): Effect.fn.Return<WorkshopAccessResult> {
    const deployment = Result.try(() => readWorkshopRuntimeEnvironment(environment));
    if (Result.isFailure(deployment)) {
      return unavailable(request, 'deployment-environment', deployment.failure);
    }
    if (deployment.success === null || deployment.success === 'development') {
      return ALLOWED_IN_DEVELOPMENT;
    }

    const read = yield* Effect.result(portStep(() => dependencies.readSession(request, environment, {
      sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
    })));
    if (Result.isFailure(read)) return unavailable(request, 'session', read.failure);
    const session: VerifiedSession = read.success;
    if (!session && !options.allowAnonymous) return UNAUTHENTICATED;
    if (session && session.principal.provider !== 'discord') return unavailable(request, 'session');

    const evaluation = yield* Effect.result(portStep(() => dependencies.accessProvider.evaluate(
      session?.principal.subject,
      environment,
    )));
    if (Result.isFailure(evaluation)) return unavailable(request, 'flags', evaluation.failure);
    return evaluation.success
      ? Object.freeze({ kind: 'allowed', source: 'access-flag', session })
      : DENIED;
  });

  return function readWorkshopAccess(
    request: Request,
    environment: Readonly<Record<string, string | undefined>> = process.env,
    options: Readonly<{ allowAnonymous?: boolean }> = {},
  ): Promise<WorkshopAccessResult> {
    return runPromise(readAccess(request, environment, options));
  };
}
