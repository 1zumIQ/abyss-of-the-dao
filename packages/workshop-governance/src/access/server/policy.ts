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
  );
  return Object.freeze(failureId === undefined
    ? { kind: 'unavailable', reason }
    : { kind: 'unavailable', reason, failureId });
}

export type WorkshopAccessPolicy = ReturnType<typeof createWorkshopAccessPolicy>;

export function createWorkshopAccessPolicy(
  dependencies: WorkshopAccessDependencies,
) {
  return async function readWorkshopAccess(
    request: Request,
    environment: Readonly<Record<string, string | undefined>> = process.env,
    options: Readonly<{ allowAnonymous?: boolean }> = {},
  ): Promise<WorkshopAccessResult> {
    let deployment;
    try {
      deployment = readWorkshopRuntimeEnvironment(environment);
    } catch (error) {
      return unavailable('deployment-environment', error);
    }
    if (deployment === null) {
      return ALLOWED_IN_DEVELOPMENT;
    }
    if (deployment === 'development') {
      return ALLOWED_IN_DEVELOPMENT;
    }

    let session: VerifiedSession;
    try {
      session = await dependencies.readSession(request, environment, {
        sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
      });
    } catch (error) {
      return unavailable('session', error);
    }
    if (!session && !options.allowAnonymous) return UNAUTHENTICATED;
    if (session && session.principal.provider !== 'discord') return unavailable('session');

    try {
      const allowed = await dependencies.accessProvider.evaluate(
        session?.principal.subject,
        environment,
      );
      return allowed
        ? Object.freeze({ kind: 'allowed', source: 'access-flag', session })
        : DENIED;
    } catch (error) {
      return unavailable('flags', error);
    }
  };
}
