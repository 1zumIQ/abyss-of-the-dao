import {
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
} from '@daoyuan/auth/session/server';
import { describe, expect, it, vi } from 'vitest';

import { createWorkshopAccessPolicy } from './policy';
import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { capturedWorkshopFailures } from '@daoyuan/workshop-observability/testing';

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

const productionEnvironment = { DAOYUAN_ENVIRONMENT: 'production', FLAGS: 'configured-for-test' };

async function withFailureReporter(
  reporter: Parameters<typeof installWorkshopFailureReporter>[0],
  run: () => Promise<void>,
) {
  installWorkshopFailureReporter(reporter);
  try {
    await run();
  } finally {
    installWorkshopFailureReporter(() => undefined);
  }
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

    const result = await dependencies.policy(request, { DAOYUAN_ENVIRONMENT: 'staging' });

    expect(result).toEqual({
      kind: 'unavailable',
      reason: 'deployment-environment',
      failureId: capturedWorkshopFailures()[0]!.failure!.failureId,
    });
    expect(dependencies.readSession).not.toHaveBeenCalled();
    expect(dependencies.evaluateFlag).not.toHaveBeenCalled();
  });

  it.each(['preview', 'production'])(
    'allows a verified %s session the access flag admits',
    async (deployment) => {
      const dependencies = createDependencies();
      const environment = { DAOYUAN_ENVIRONMENT: deployment, FLAGS: 'configured-for-test' };

      await expect(dependencies.policy(request, environment)).resolves.toEqual({
        kind: 'allowed',
        source: 'access-flag',
        session: verifiedSession(),
      });
      expect(dependencies.readSession).toHaveBeenCalledExactlyOnceWith(
        request,
        environment,
        { sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK },
      );
      expect(dependencies.evaluateFlag).toHaveBeenCalledExactlyOnceWith(
        'opaque-verified-subject',
        environment,
      );
    },
  );

  it('reports a Production request without a session as unauthenticated before evaluating the flag', async () => {
    const dependencies = createDependencies(null);

    await expect(dependencies.policy(request, productionEnvironment))
      .resolves.toEqual({ kind: 'unauthenticated' });
    expect(dependencies.evaluateFlag).not.toHaveBeenCalled();
  });

  it('denies a Production session the access flag rejects', async () => {
    const dependencies = createDependencies(verifiedSession(), false);

    await expect(dependencies.policy(request, productionEnvironment))
      .resolves.toEqual({ kind: 'denied' });
  });

  it('maps a session failure to the unavailable session category without evaluating the flag', async () => {
    const dependencies = createDependencies();
    dependencies.readSession.mockRejectedValueOnce(new Error('session configuration failed'));

    const result = await dependencies.policy(request, productionEnvironment);

    expect(result).toEqual({
      kind: 'unavailable', reason: 'session', failureId: capturedWorkshopFailures()[0]!.failure!.failureId,
    });
    expect(dependencies.evaluateFlag).not.toHaveBeenCalled();
  });

  it('maps a flag provider failure to the unavailable flags category', async () => {
    const dependencies = createDependencies();
    dependencies.evaluateFlag.mockRejectedValueOnce(new Error('provider unavailable'));

    const result = await dependencies.policy(request, productionEnvironment);

    expect(result).toEqual({
      kind: 'unavailable', reason: 'flags', failureId: capturedWorkshopFailures()[0]!.failure!.failureId,
    });
  });

  it.each([
    [false, { kind: 'denied' }],
    [true, { kind: 'allowed', source: 'access-flag', session: null }],
  ])('checks an anonymous database consumer against flag value %s without turning it into authentication', async (flagValue, expected) => {
    const environment = { DAOYUAN_ENVIRONMENT: 'production' };
    const dependencies = createDependencies(null, flagValue);

    expect(await dependencies.policy(request, environment, { allowAnonymous: true }))
      .toEqual(expected);
    expect(dependencies.evaluateFlag).toHaveBeenCalledWith(undefined, environment);
    expect(await dependencies.policy(request, environment)).toEqual({ kind: 'unauthenticated' });
  });

  it('reports an unavailable check without identities or provider diagnostics', async () => {
    const report = vi.fn();
    await withFailureReporter(report, async () => {
      const dependencies = createDependencies();
      dependencies.evaluateFlag.mockRejectedValueOnce(new Error('secret provider endpoint and identity'));
      expect(await dependencies.policy(request, { DAOYUAN_ENVIRONMENT: 'production' }))
        .toEqual({ kind: 'unavailable', reason: 'flags' });
    });
    expect(report).toHaveBeenCalledOnce();
    const [error, context, reportedRequest] = report.mock.calls[0]!;
    expect(context).toMatchObject({ httpStatus: 503,
      errorProjection: { kind: 'WorkshopAccessUnavailable', reason: 'flags' } });
    expect(`${String(error)} ${JSON.stringify(context)}`).not.toMatch(/secret provider|opaque-verified-subject/);
    // The reporter takes the Ray ID and the query-free path from it.
    expect(reportedRequest).toBe(request);
  });

  it('does not report an expected unauthenticated or denied check', async () => {
    const report = vi.fn();
    await withFailureReporter(report, async () => {
      await createDependencies(null).policy(request, { DAOYUAN_ENVIRONMENT: 'production' });
      await createDependencies(verifiedSession(), false).policy(request, { DAOYUAN_ENVIRONMENT: 'production' });
    });
    expect(report).not.toHaveBeenCalled();
  });

  it('keeps the reported failure identity on an unavailable check', async () => {
    await withFailureReporter((error, context) => (
      createSanitizedWorkshopFailure(error, 'cloudflare-worker', context)
    ), async () => {
      const dependencies = createDependencies();
      dependencies.evaluateFlag.mockRejectedValueOnce(new Error('provider unavailable'));
      expect(await dependencies.policy(request, { DAOYUAN_ENVIRONMENT: 'production' })).toEqual({
        kind: 'unavailable', reason: 'flags', failureId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
      });
    });
  });
});
