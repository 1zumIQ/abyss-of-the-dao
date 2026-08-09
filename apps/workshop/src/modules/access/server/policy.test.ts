import {
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
} from '@daoyuan/auth/session/server';
import { describe, expect, it, vi } from 'vitest';

import { createWorkshopAccessPolicy } from './policy';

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
    evaluate: evaluateFlag,
  };
  return {
    readSession,
    evaluateFlag,
    policy: createWorkshopAccessPolicy({
      readSession,
      accessProvider,
    }),
  };
}

describe('Workshop access policy', () => {
  it.each([
    ['local unset', {}],
    ['local empty', { VERCEL_ENV: '' }],
    ['Development', { VERCEL_ENV: 'development' }],
  ] as const)('opens %s before session or provider I/O', async (_name, environment) => {
    const dependencies = createDependencies();

    await expect(dependencies.policy(request, environment)).resolves.toEqual({
      kind: 'allowed',
      source: 'development',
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

  it('requires the access flag in Preview', async () => {
    const dependencies = createDependencies();
    const environment = {
      VERCEL_ENV: 'preview',
      FLAGS: 'configured-for-test',
    };

    await expect(dependencies.policy(request, environment)).resolves.toEqual({
      kind: 'allowed',
      source: 'access-flag',
    });
    expect(dependencies.readSession).toHaveBeenCalledOnce();
    expect(dependencies.evaluateFlag).toHaveBeenCalledWith(
      'opaque-verified-subject',
      environment,
    );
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
      source: 'access-flag',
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

  it('maps session and flag failures to stable unavailable categories', async () => {
    const readSession = vi.fn(async () => {
      throw new Error('session configuration failed');
    });
    const evaluateFlag = vi.fn(async () => true);
    const sessionFailure = createWorkshopAccessPolicy({
      readSession,
      accessProvider: {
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
