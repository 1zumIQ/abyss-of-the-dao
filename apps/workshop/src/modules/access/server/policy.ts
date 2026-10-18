import 'server-only';

import { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import {
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
} from '@daoyuan/auth/session/server';

import { evaluateWorkshopProductionAccessFlag } from './flag';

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
  evaluateFlag: typeof evaluateWorkshopProductionAccessFlag;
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

function productionFlagsSdkKey(
  environment: Readonly<Record<string, string | undefined>>,
): string | null {
  const value = environment.FLAGS;
  return typeof value === 'string'
    && value.length > 0
    && value === value.trim()
    ? value
    : null;
}

export function createWorkshopProductionAccessPolicy(
  dependencies: WorkshopProductionAccessDependencies = {
    readSession: readVerifiedAuthSession,
    evaluateFlag: evaluateWorkshopProductionAccessFlag,
  },
) {
  return async function readWorkshopProductionAccess(
    request: Request,
    environment: Readonly<Record<string, string | undefined>> = process.env,
  ): Promise<WorkshopProductionAccessResult> {
    const deploymentEnvironment = environment.VERCEL_ENV;
    if (
      deploymentEnvironment === undefined
      || deploymentEnvironment === ''
      || deploymentEnvironment === 'preview'
      || deploymentEnvironment === 'development'
    ) {
      return ALLOWED_OUTSIDE_PRODUCTION;
    }
    if (deploymentEnvironment !== 'production') {
      return unavailable('deployment-environment');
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

    const sdkKey = productionFlagsSdkKey(environment);
    if (!sdkKey) return unavailable('flags');

    try {
      const allowed = await dependencies.evaluateFlag(
        session.principal.subject,
        sdkKey,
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
