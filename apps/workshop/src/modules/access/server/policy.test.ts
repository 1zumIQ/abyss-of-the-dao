import {
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
} from '@daoyuan/auth/session/server';
import { describe, expect, it, vi } from 'vitest';

import { createWorkshopProductionAccessPolicy } from './policy';

const request = new Request('https://workshop.example/workshop', {
  headers: {
    Cookie: 'vercel-flag-overrides=client-value',
    'X-Workshop-Identity': 'client-supplied',
    'X-Workshop-Access-Granted': 'true',
  },
});

function verifiedSession() {
  return {
    principal: {
      provider: 'discord' as const,
      subject: 'opaque-verified-subject',
    },
    identitySnapshot: {
      username: 'fixture',
      displayName: 'Fixture',
      avatarHash: null,
    },
    issuedAt: 1_722_000_000,
  };
}

function createDependencies(
  session: ReturnType<typeof verifiedSession> | null = verifiedSession(),
  flagValue = true,
) {
  const readSession = vi.fn(async () => session);
  const evaluateFlag = vi.fn(async () => flagValue);
  const accessProvider = {
    isConfigured(environment: Readonly<Record<string, string | undefined>>) {
      const value = environment.FLAGS;
      return typeof value === 'string'
        && value.length > 0
        && value === value.trim();
    },
    evaluate: evaluateFlag,
  };
  return {
    readSession,
    evaluateFlag,
    policy: createWorkshopProductionAccessPolicy({
      readSession,
      accessProvider,
    }),
  };
}

describe('Workshop Production access policy', () => {
  it.each([
    ['local unset', {}],
    ['local empty', { VERCEL_ENV: '' }],
    ['Preview', { VERCEL_ENV: 'preview' }],
    ['Development', { VERCEL_ENV: 'development' }],
  ] as const)('opens %s before session or provider I/O', async (_name, environment) => {
    const dependencies = createDependencies();

    await expect(dependencies.policy(request, environment)).resolves.toEqual({
      kind: 'allowed',
      source: 'non-production',
    });
    expect(dependencies.readSession).not.toHaveBeenCalled();
    expect(dependencies.evaluateFlag).not.toHaveBeenCalled();
  });

  it('fails closed on an unknown non-empty deployment environment', async () => {
    const dependencies = createDependencies();

    await expect(dependencies.policy(request, {
      VERCEL_ENV: 'staging',
    })).resolves.toEqual({
      kind: 'unavailable',
      reason: 'deployment-environment',
    });
    expect(dependencies.readSession).not.toHaveBeenCalled();
    expect(dependencies.evaluateFlag).not.toHaveBeenCalled();
  });

  it('distinguishes missing, rejected, and allowed Production sessions', async () => {
    const unauthenticated = createDependencies(null);
    await expect(unauthenticated.policy(request, {
      VERCEL_ENV: 'production',
      FLAGS: 'configured-for-test',
    })).resolves.toEqual({ kind: 'unauthenticated' });
    expect(unauthenticated.evaluateFlag).not.toHaveBeenCalled();

    const denied = createDependencies(verifiedSession(), false);
    await expect(denied.policy(request, {
      VERCEL_ENV: 'production',
      FLAGS: 'configured-for-test',
    })).resolves.toEqual({ kind: 'denied' });

    const allowed = createDependencies();
    const environment = {
      VERCEL_ENV: 'production',
      FLAGS: 'configured-for-test',
    };
    await expect(allowed.policy(request, environment)).resolves.toEqual({
      kind: 'allowed',
      source: 'production-flag',
    });
    expect(allowed.readSession).toHaveBeenCalledOnce();
    expect(allowed.readSession).toHaveBeenCalledWith(
      request,
      environment,
      { sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK },
    );
    expect(allowed.evaluateFlag).toHaveBeenCalledOnce();
    expect(allowed.evaluateFlag).toHaveBeenCalledWith(
      'opaque-verified-subject',
      environment,
    );
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['surrounding whitespace', ' configured-for-test '],
  ])('treats a %s Production FLAGS key as unavailable', async (_name, flags) => {
    const dependencies = createDependencies();

    await expect(dependencies.policy(request, {
      VERCEL_ENV: 'production',
      FLAGS: flags,
    })).resolves.toEqual({
      kind: 'unavailable',
      reason: 'flags',
    });
    expect(dependencies.readSession).toHaveBeenCalledOnce();
    expect(dependencies.evaluateFlag).not.toHaveBeenCalled();
  });

  it('maps session and flag failures to stable unavailable categories', async () => {
    const readSession = vi.fn(async () => {
      throw new Error('session configuration failed');
    });
    const evaluateFlag = vi.fn(async () => true);
    const sessionFailure = createWorkshopProductionAccessPolicy({
      readSession,
      accessProvider: {
        isConfigured: () => true,
        evaluate: evaluateFlag,
      },
    });

    await expect(sessionFailure(request, {
      VERCEL_ENV: 'production',
      FLAGS: 'configured-for-test',
    })).resolves.toEqual({
      kind: 'unavailable',
      reason: 'session',
    });
    expect(evaluateFlag).not.toHaveBeenCalled();

    const flagFailure = createDependencies();
    flagFailure.evaluateFlag.mockRejectedValueOnce(
      new Error('provider unavailable'),
    );
    await expect(flagFailure.policy(request, {
      VERCEL_ENV: 'production',
      FLAGS: 'configured-for-test',
    })).resolves.toEqual({
      kind: 'unavailable',
      reason: 'flags',
    });
  });
});
