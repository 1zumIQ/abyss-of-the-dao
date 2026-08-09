import 'server-only';

import { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import {
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
} from '@daoyuan/auth/session/server';
import {
  workshopAccessFlagProvider,
} from '#workshop/provider/production-access';
import {
  readWorkshopRuntimeEnvironment,
} from '#workshop/provider/runtime-environment';
import type {
  WorkshopAccessFlagProvider,
} from './provider';

export type WorkshopAccessResult =
  | Readonly<{
      kind: 'allowed';
      source: 'development' | 'access-flag';
    }>
  | Readonly<{ kind: 'unauthenticated' }>
  | Readonly<{ kind: 'denied' }>
  | Readonly<{
      kind: 'unavailable';
      reason: 'deployment-environment' | 'session' | 'flags';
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
): WorkshopAccessResult {
  return Object.freeze({ kind: 'unavailable', reason });
}

export function createWorkshopAccessPolicy(
  dependencies: WorkshopAccessDependencies = {
    readSession: readVerifiedAuthSession,
    accessProvider: workshopAccessFlagProvider,
  },
) {
  return async function readWorkshopAccess(
    request: Request,
    environment: Readonly<Record<string, string | undefined>> = process.env,
  ): Promise<WorkshopAccessResult> {
    let deployment;
    try {
      deployment = readWorkshopRuntimeEnvironment(environment);
    } catch {
      return unavailable('deployment-environment');
    }
    if (deployment === null) {
      return ALLOWED_IN_DEVELOPMENT;
    }
    if (deployment === 'development') {
      return ALLOWED_IN_DEVELOPMENT;
    }

    let session: Awaited<ReturnType<typeof readVerifiedAuthSession>>;
    try {
      session = await dependencies.readSession(request, environment, {
        sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
      });
    } catch {
      return unavailable('session');
    }
    if (!session) return UNAUTHENTICATED;
    if (session.principal.provider !== 'discord') return unavailable('session');

    try {
      const allowed = await dependencies.accessProvider.evaluate(
        session.principal.subject,
        environment,
      );
      return allowed
        ? Object.freeze({ kind: 'allowed', source: 'access-flag' })
        : DENIED;
    } catch {
      return unavailable('flags');
    }
  };
}

export const readWorkshopAccess = createWorkshopAccessPolicy();
