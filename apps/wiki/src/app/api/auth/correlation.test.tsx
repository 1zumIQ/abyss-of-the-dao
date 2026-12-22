import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getClient, getCurrentScope } from '@sentry/browser';
import { parseEnvelope, type Envelope, type ErrorEvent } from '@sentry/core';
import { cleanup, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';

const delivered = vi.hoisted(() => [] as Envelope[]);

vi.mock('@sentry/browser', async () => {
  const sdk = await vi.importActual<typeof import('@sentry/browser')>('@sentry/browser');
  const { createTransport, parseEnvelope } = await vi.importActual<typeof import('@sentry/core')>('@sentry/core');
  return {
    ...sdk,
    makeFetchTransport: (options: Parameters<typeof sdk.makeFetchTransport>[0]) => createTransport(options, async (request) => {
      delivered.push(parseEnvelope(request.body));
      return { statusCode: 200 };
    }),
  };
});
// Vitest resolves Next's server entry; use its real browser SDK exports in jsdom.
vi.mock('@sentry/nextjs', async () => import('@sentry/browser'));

const dsn = 'https://public@sentry.example/42';
const browserBuildId = 'd98249f0-385e-4242-a3b9-1a1f9f143c8a';

/** Loads the Wiki browser entry exactly as the framework does, with build-time inputs. */
async function startWiki(enabled: string) {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED', enabled);
  vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', dsn);
  vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WIKI_ENVIRONMENT', 'preview');
  vi.stubEnv('__VINEXT_BUILD_ID', browserBuildId);
  const preference = await import('@daoyuan/monitoring/error-reporting-preference');
  const reporter = await import('@daoyuan/wiki-observability/client');
  await import('../../../instrumentation-client');
  await vi.dynamicImportSettled();
  return { ...preference, ...reporter };
}

function outgoingEvents(): ErrorEvent[] {
  return delivered.flatMap(([, items]) => items
    .filter(([header]) => header.type === 'event')
    .map(([, event]) => event as ErrorEvent));
}

beforeEach(() => {
  window.localStorage.clear();
  delivered.length = 0;
});

afterEach(async () => {
  cleanup();
  await vi.dynamicImportSettled();
  await getClient()?.close(1_000);
  getCurrentScope().setClient(undefined);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Auth diagnostic correlation', () => {
  it.each(['correlated', 'invalid-id', 'no-consent'] as const)(
    'carries a real Auth route failure across serialized server and browser events: %s',
    async (scenario) => {
      const wiki = await startWiki('true');
      const Sentry = await import('@sentry/cloudflare');
      const { wikiCloudflareSentryOptions } = await import('#wiki/provider/observability');
      const { AUTH_FAILURE_ID_HEADER, readAuthFailureId } = await import('@daoyuan/auth/contracts');
      const { GET } = await import('./session/route');
      vi.stubEnv('DAOYUAN_ENVIRONMENT', 'development');
      vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', 'invalid-secret-value');
      const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const serverEvents: ErrorEvent[] = [];
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
        for (const [header, payload] of parseEnvelope(init?.body as string | Uint8Array)[1]) {
          if (header.type === 'event') serverEvents.push(payload as ErrorEvent);
        }
        return new Response(null, { status: 200 });
      });
      const worker = Sentry.withSentry(wikiCloudflareSentryOptions, { fetch: GET }) as unknown as {
        fetch(request: Request, environment: unknown, context: unknown): Promise<Response>;
      };
      const waits: Promise<unknown>[] = [];
      const response = await worker.fetch(
        new Request(`${window.location.origin}/api/auth/session`),
        { DAOYUAN_ENVIRONMENT: 'preview', DAOYUAN_WIKI_SENTRY_ENABLED: 'true', SENTRY_DSN: dsn },
        { waitUntil: (promise: Promise<unknown>) => waits.push(promise), passThroughOnException() {}, props: {} },
      );
      await Promise.all(waits);
      await waitFor(() => expect(serverEvents).toHaveLength(1));
      const record = JSON.parse(String(output.mock.calls[0]?.[0])) as { failureId: string };
      expect(response.status).toBe(503);
      expect(readAuthFailureId(response.headers)).toBe(record.failureId);
      expect(serverEvents[0]?.tags?.['wiki.failure_id']).toBe(record.failureId);
      expect(serverEvents[0]?.exception?.values).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'AuthConfigError' }),
      ]));
      const body = await response.clone().text();
      expect(body).not.toContain(record.failureId);
      expect(body).not.toContain('invalid-secret-value');
      if (scenario === 'invalid-id') response.headers.set(AUTH_FAILURE_ID_HEADER, 'invalid-id');
      fetchMock.mockImplementation(async (input) => {
        expect(String(input)).toBe('/api/auth/session');
        return response.clone();
      });
      if (scenario !== 'no-consent') wiki.writeErrorReportingPreference(true);
      await vi.dynamicImportSettled();
      const { AuthProvider, useAuth } = await import('@daoyuan/auth/wiki/client');
      const { reportWikiAuthFailure } = await import('@/app/composition/auth-failure-reporting');
      function Status() { return createElement('output', null, useAuth().status); }
      const view = render(createElement(AuthProvider, { reportFailure: reportWikiAuthFailure }, createElement(Status)));
      await waitFor(() => expect(view.getByText('error')).toBeTruthy());
      await getClient()?.flush(1_000);
      if (scenario === 'no-consent') {
        expect(outgoingEvents()).toHaveLength(0);
      } else {
        expect(outgoingEvents()).toHaveLength(1);
        const browserEvent = outgoingEvents()[0]!;
        const browserId = browserEvent.tags?.['wiki.failure_id'];
        expect(browserEvent.contexts?.wiki).toMatchObject({ failureId: browserId, operation: 'auth' });
        if (scenario === 'correlated') expect(browserId).toBe(record.failureId);
        else {
          expect(browserId).not.toBe(record.failureId);
          expect(browserId).not.toBe('invalid-id');
        }
        expect(JSON.stringify(browserEvent)).not.toContain('invalid-secret-value');
      }
    },
  );

  it.each([
    ['Chrome', 'Failed to fetch'],
    ['Safari', 'Load failed'],
  ])('reports a rejected session read with its attempts and endpoint, in one group for %s', async (_browser, wording) => {
    const wiki = await startWiki('true');
    wiki.writeErrorReportingPreference(true);
    await vi.dynamicImportSettled();
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') throw new TypeError(wording);
      return new Response(null, { status: 200 });
    });
    const { AuthProvider, useAuth } = await import('@daoyuan/auth/wiki/client');
    const { reportWikiAuthFailure } = await import('@/app/composition/auth-failure-reporting');
    function Status() { return createElement('output', null, useAuth().status); }
    const view = render(createElement(AuthProvider, { reportFailure: reportWikiAuthFailure }, createElement(Status)));
    await waitFor(() => expect(view.getByText('error')).toBeTruthy());
    await getClient()?.flush(1_000);

    expect(output).toHaveBeenCalledOnce();
    const [browserEvent] = outgoingEvents();
    expect(browserEvent?.exception?.values).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'TypeError', value: wording }),
    ]));
    expect(browserEvent?.contexts?.wiki).toMatchObject({
      operation: 'auth',
      stage: 'session-confirmation',
      reason: 'network',
      details: {
        endpoint: '/session',
        elapsedMs: expect.any(Number),
        pageHidden: false,
        attempts: 4,
        sessionBefore: 'unknown',
      },
    });
    expect(browserEvent?.fingerprint).toEqual(['wiki', 'auth', 'network', 'session-confirmation']);
  });
});
