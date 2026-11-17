import {
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
} from '@daoyuan/auth/session/server';
import { describe, expect, it, vi } from 'vitest';

import { createWorkshopAccessPolicy } from './policy';
import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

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
    ['local empty', { DAOYUAN_ENVIRONMENT: '' }],
    ['Development', { DAOYUAN_ENVIRONMENT: 'development' }],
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
      DAOYUAN_ENVIRONMENT: 'staging',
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
      DAOYUAN_ENVIRONMENT: 'preview',
      FLAGS: 'configured-for-test',
    };

    await expect(dependencies.policy(request, environment)).resolves.toEqual({
      kind: 'allowed',
      source: 'access-flag',
      session: verifiedSession(),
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
      DAOYUAN_ENVIRONMENT: 'production',
      FLAGS: 'configured-for-test',
    })).resolves.toEqual({ kind: 'unauthenticated' });
    expect(unauthenticated.evaluateFlag).not.toHaveBeenCalled();

    const denied = createDependencies(verifiedSession(), false);
    await expect(denied.policy(request, {
      DAOYUAN_ENVIRONMENT: 'production',
      FLAGS: 'configured-for-test',
    })).resolves.toEqual({ kind: 'denied' });

    const allowed = createDependencies();
    const environment = {
      DAOYUAN_ENVIRONMENT: 'production',
      FLAGS: 'configured-for-test',
    };
    await expect(allowed.policy(request, environment)).resolves.toEqual({
      kind: 'allowed',
      source: 'access-flag',
      session: verifiedSession(),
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
      DAOYUAN_ENVIRONMENT: 'production',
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
      DAOYUAN_ENVIRONMENT: 'production',
      FLAGS: 'configured-for-test',
    })).resolves.toEqual({
      kind: 'unavailable',
      reason: 'flags',
    });
  });

  it('checks anonymous database consumers without turning the flag into authentication', async () => {
    const environment = { DAOYUAN_ENVIRONMENT: 'production' };
    for (const flagValue of [false, true]) {
      const dependencies = createDependencies(null, flagValue);
      expect(await dependencies.policy(request, environment, { allowAnonymous: true }))
        .toEqual(flagValue ? { kind: 'allowed', source: 'access-flag', session: null } : { kind: 'denied' });
      expect(dependencies.evaluateFlag).toHaveBeenCalledWith(undefined, environment);
      expect(await dependencies.policy(request, environment)).toEqual({ kind: 'unauthenticated' });
    }
  });

  it('reports an unavailable check without identities or provider diagnostics, but not expected rejection', async () => {
    const report = vi.fn();
    installWorkshopFailureReporter(report);
    try {
      const dependencies = createDependencies();
      dependencies.evaluateFlag.mockRejectedValueOnce(new Error('secret provider endpoint and identity'));
      expect(await dependencies.policy(request, { DAOYUAN_ENVIRONMENT: 'production' }))
        .toEqual({ kind: 'unavailable', reason: 'flags' });
      expect(report).toHaveBeenCalledOnce();
      const [error, context, reportedRequest] = report.mock.calls[0]!;
      expect(context).toMatchObject({ httpStatus: 503,
        errorProjection: { kind: 'WorkshopAccessUnavailable', reason: 'flags' } });
      expect(`${String(error)} ${JSON.stringify(context)}`).not.toMatch(/secret provider|opaque-verified-subject/);
      expect(reportedRequest).toBeUndefined();
      await createDependencies(null).policy(request, { DAOYUAN_ENVIRONMENT: 'production' });
      await createDependencies(verifiedSession(), false).policy(request, { DAOYUAN_ENVIRONMENT: 'production' });
      expect(report).toHaveBeenCalledOnce();
    } finally {
      installWorkshopFailureReporter(() => undefined);
    }
  });

  it('keeps the reported failure identity on an unavailable check', async () => {
    installWorkshopFailureReporter((error, context) => (
      createSanitizedWorkshopFailure(error, 'cloudflare-worker', context)
    ));
    try {
      const dependencies = createDependencies();
      dependencies.evaluateFlag.mockRejectedValueOnce(new Error('provider unavailable'));
      expect(await dependencies.policy(request, { DAOYUAN_ENVIRONMENT: 'production' })).toEqual({
        kind: 'unavailable', reason: 'flags', failureId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
      });
    } finally {
      installWorkshopFailureReporter(() => undefined);
    }
  });
});
