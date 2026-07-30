import 'server-only';

import { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import {
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
} from '@daoyuan/auth/session/server';
import {
  workshopProductionAccessProvider,
} from '#workshop/provider/production-access';
import {
  readWorkshopRuntimeEnvironment,
} from '#workshop/provider/runtime-environment';
import type {
  WorkshopProductionAccessProvider,
} from './provider';

export type WorkshopProductionAccessResult =
  | Readonly<{
      kind: 'allowed';
      source: 'non-production' | 'production-flag';
    }>
  | Readonly<{ kind: 'unauthenticated' }>
  | Readonly<{ kind: 'denied' }>
  | Readonly<{
      kind: 'unavailable';
      reason: 'deployment-environment' | 'session' | 'flags';
    }>;

type WorkshopProductionAccessDependencies = Readonly<{
  readSession: typeof readVerifiedAuthSession;
  accessProvider: WorkshopProductionAccessProvider;
}>;

const ALLOWED_OUTSIDE_PRODUCTION = Object.freeze({
  kind: 'allowed',
  source: 'non-production',
} as const);
const UNAUTHENTICATED = Object.freeze({ kind: 'unauthenticated' } as const);
const DENIED = Object.freeze({ kind: 'denied' } as const);

function unavailable(
  reason: Extract<WorkshopProductionAccessResult, { kind: 'unavailable' }>['reason'],
): WorkshopProductionAccessResult {
  return Object.freeze({ kind: 'unavailable', reason });
}

export function createWorkshopProductionAccessPolicy(
  dependencies: WorkshopProductionAccessDependencies = {
    readSession: readVerifiedAuthSession,
    accessProvider: workshopProductionAccessProvider,
  },
) {
  return async function readWorkshopProductionAccess(
    request: Request,
    environment: Readonly<Record<string, string | undefined>> = process.env,
  ): Promise<WorkshopProductionAccessResult> {
    let deployment;
    try {
      deployment = readWorkshopRuntimeEnvironment(environment);
    } catch {
      return unavailable('deployment-environment');
    }
    if (deployment === null) {
      return ALLOWED_OUTSIDE_PRODUCTION;
    }
    if (deployment === 'preview' || deployment === 'development') {
      return ALLOWED_OUTSIDE_PRODUCTION;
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

    if (!dependencies.accessProvider.isConfigured(environment)) {
      return unavailable('flags');
    }

    try {
      const allowed = await dependencies.accessProvider.evaluate(
        session.principal.subject,
        environment,
      );
      return allowed
        ? Object.freeze({ kind: 'allowed', source: 'production-flag' })
        : DENIED;
    } catch {
      return unavailable('flags');
    }
  };
}

export const readWorkshopProductionAccess =
  createWorkshopProductionAccessPolicy();
