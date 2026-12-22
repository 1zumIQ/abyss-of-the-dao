import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getClient, getCurrentScope } from '@sentry/browser';
import type { Envelope, ErrorEvent } from '@sentry/core';
import { cleanup, render, renderHook, waitFor } from '@testing-library/react';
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
  await import('./instrumentation-client');
  await vi.dynamicImportSettled();
  return { ...preference, ...reporter };
}

function outgoingEvents(): ErrorEvent[] {
  return delivered.flatMap(([, items]) => items
    .filter(([header]) => header.type === 'event')
    .map(([, event]) => event as ErrorEvent));
}

function raise(error: Error): void {
  // jsdom's window is separate from the global where the SDK installs platform callbacks.
  globalThis.onerror?.(error.message, 'https://example.test/wiki.js', 8, 4, error);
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

describe('Wiki browser error reporting', () => {
  it.each(['network', 'json', 'schema', 'server'] as const)(
    'reports auth %s failures from the real provider with the original diagnostic evidence',
    async (kind) => {
      const wiki = await startWiki('true');
      wiki.writeErrorReportingPreference(true);
      await vi.dynamicImportSettled();
      const { AuthProvider, useAuth } = await import('@daoyuan/auth/wiki/client');
      const { reportWikiAuthFailure } = await import('@/app/composition/auth-failure-reporting');
      const error = new TypeError('Auth connection interrupted');
      vi.stubGlobal('fetch', vi.fn(async () => {
        if (kind === 'network') throw error;
        if (kind === 'json') return new Response('<html>Unavailable</html>');
        if (kind === 'server') return new Response(null, { status: 503 });
        return Response.json({ schemaVersion: 1, data: {
          authenticated: 'invalid', sessionKey: 'private-session-material',
        } });
      }));
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      function Status() { return createElement('output', null, useAuth().status); }
      const view = render(createElement(AuthProvider, { reportFailure: reportWikiAuthFailure }, createElement(Status)));
      await waitFor(() => expect(view.getByText('error')).toBeTruthy());
      await getClient()!.flush(1_000);

      expect(outgoingEvents()).toHaveLength(1);
      const event = outgoingEvents()[0]!;
      expect(event.contexts?.wiki).toMatchObject({
        operation: 'auth',
        stage: 'session-confirmation',
        reason: { network: 'network', json: 'response-not-json', schema: 'invalid-schema', server: 'server-unavailable' }[kind],
        details: {
          // A page that never confirmed a session reports that, not a sign-out.
          sessionBefore: 'unknown',
          attempts: kind === 'network' || kind === 'server' ? 4 : 1,
          ...(kind === 'server' ? { status: 503 } : {}),
        },
      });
      expect(event.tags).toMatchObject({
        'daoyuan.operation': 'auth', 'daoyuan.stage': 'session-confirmation', 'daoyuan.reason': event.contexts?.wiki?.reason,
      });
      if (kind === 'network') {
        expect(event.exception?.values).toEqual(expect.arrayContaining([
          expect.objectContaining({ type: 'TypeError', value: error.message }),
        ]));
      }
      if (kind === 'schema') {
        expect(JSON.stringify(event)).toContain('authenticated');
        expect(JSON.stringify(event)).not.toContain('private-session-material');
      }
    },
  );

  it.each(['no-consent', 'forbidden', 'anonymous'] as const)(
    'keeps auth %s outside remote error reporting',
    async (kind) => {
      const wiki = await startWiki('true');
      if (kind !== 'no-consent') wiki.writeErrorReportingPreference(true);
      await vi.dynamicImportSettled();
      const { AuthProvider, useAuth } = await import('@daoyuan/auth/wiki/client');
      const { reportWikiAuthFailure } = await import('@/app/composition/auth-failure-reporting');
      const { encodeAuthSessionResponse } = await import('@daoyuan/auth/contracts');
      vi.stubGlobal('fetch', vi.fn(async () => {
        if (kind === 'no-consent') throw new TypeError('Offline without consent');
        if (kind === 'forbidden') return new Response(null, { status: 403 });
        return Response.json(encodeAuthSessionResponse({ authenticated: false, reason: 'cookie-missing' }));
      }));
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      function Status() { return createElement('output', null, useAuth().status); }
      const view = render(createElement(AuthProvider, { reportFailure: reportWikiAuthFailure }, createElement(Status)));
      await waitFor(() => expect(view.getByText(kind === 'anonymous' ? 'unauthenticated' : 'error')).toBeTruthy());
      await getClient()?.flush(1_000);
      expect(outgoingEvents()).toHaveLength(0);
    },
  );

  it('lets the modal owner report an asset failure once with its resource context', async () => {
    const wiki = await startWiki('true');
    wiki.writeErrorReportingPreference(true);
    await vi.dynamicImportSettled();
    const {
      requestWikiCatalogAssetData, WikiCatalogDataError,
    } = await import('@/shared/catalog/http');
    const { useWikiCatalogAssetFailureDiagnostic } = await import('@/features/modal/character/asset-failure-diagnostic');
    const { modalCharacterAssetCodec } = await import('@/features/modal/assets/contracts');
    const cause = new TypeError('Asset transfer interrupted');
    vi.stubGlobal('fetch', vi.fn(async () => { throw cause; }));
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const pathname = '/api/v1/catalog/modal/builtin-characters/v53/2.fixture.json';
    const error = await requestWikiCatalogAssetData(pathname, modalCharacterAssetCodec, {
      sourceVersion: 'v53', revision: 'fixture',
    }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ kind: 'network', cause });
    if (!(error instanceof WikiCatalogDataError)) throw new Error('Expected a catalog read failure');

    const { rerender } = renderHook(() => useWikiCatalogAssetFailureDiagnostic({
      error, pathname, resource: 'character', version: 'v53',
    }));
    rerender();
    await getClient()!.flush(1_000);
    expect(output).toHaveBeenCalledOnce();
    expect(outgoingEvents()).toHaveLength(1);
    expect(outgoingEvents()[0]?.contexts?.wiki).toMatchObject({
      operation: 'catalog_asset_read',
      stage: 'transport',
      reason: 'request-failed',
      httpStatus: null,
      details: { pathname, resource: 'character', version: 'v53' },
    });
    expect(outgoingEvents()[0]?.exception?.values).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: cause.name, value: cause.message }),
    ]));
  });

  it('groups one catalog failure across browser wordings and apart from another failure of the same read', async () => {
    const wiki = await startWiki('true');
    wiki.writeErrorReportingPreference(true);
    await vi.dynamicImportSettled();
    const { requestWikiCatalogData } = await import('@/shared/catalog/http');
    const { modalCharacterAssetCodec } = await import('@/features/modal/assets/contracts');
    const { WIKI_CATALOG_PROJECTION_REVISION_HEADER } = await import('@/shared/catalog/projection-contracts');
    const interrupted = () => new Response(new ReadableStream({
      pull(controller) { controller.error(new TypeError('Load failed')); },
    }), { headers: { [WIKI_CATALOG_PROJECTION_REVISION_HEADER]: 'fixture' } });
    const responses = [
      () => { throw new TypeError('Failed to fetch'); },
      () => { throw new TypeError('Load failed'); },
      interrupted,
    ];
    for (const respond of responses) {
      vi.stubGlobal('fetch', vi.fn(async () => respond()));
      await requestWikiCatalogData('/catalog', modalCharacterAssetCodec, { sourceVersion: 'v53', revision: 'fixture' })
        .catch(() => undefined);
    }
    await getClient()!.flush(1_000);

    const [chrome, safari, response] = outgoingEvents();
    expect(chrome?.fingerprint).toEqual(['wiki', 'catalog_data_read', 'request-failed', 'transport']);
    expect(safari?.fingerprint).toEqual(chrome?.fingerprint);
    expect(response?.fingerprint).toEqual(['wiki', 'catalog_data_read', 'response-interrupted', 'response']);
  });

  it.each([
    { label: 'deployment disabled', enabled: 'false', consent: true },
    { label: 'no user consent', enabled: 'true', consent: false },
  ])('keeps reporting local with $label', async ({ enabled, consent }) => {
    window.localStorage.setItem(
      'daoyuan_workshop_error_reporting',
      JSON.stringify({ schemaVersion: 1, data: { enabled: consent } }),
    );
    const wiki = await startWiki(enabled);
    expect(getClient()).toBeUndefined();

    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failureId = wiki.reportWikiClientFailure(new Error('local failure'), { operation: 'render_share' });
    expect(output.mock.calls[0]?.[0]).toContain(failureId);
    expect(delivered).toEqual([]);
  });

  it('uploads consented exceptions with full details through the shared transport until opt-out', async () => {
    const wiki = await startWiki('true');
    expect(wiki.writeErrorReportingPreference(true)).toBe(true);
    await vi.dynamicImportSettled();
    const client = getClient()!;

    raise(new TypeError('Asset https://cdn.example/a.json?token=secret failed'));
    await client.flush(1_000);
    expect(outgoingEvents()[0]).toMatchObject({
      environment: 'preview',
      release: browserBuildId,
      tags: { 'daoyuan.app': 'wiki', 'daoyuan.runtime': 'browser' },
      exception: { values: [expect.objectContaining({
        type: 'TypeError',
        value: 'Asset https://cdn.example/a.json?[Redacted] failed',
      })] },
    });

    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new Error('share lookup failed'), { reason: 'redis unavailable' });
    const failureId = wiki.reportWikiClientFailure(error, { operation: 'render_share' }, { logToConsole: false });
    expect(output).not.toHaveBeenCalled();
    expect(wiki.reportWikiClientFailure(error, { operation: 'render_share' })).toBe(failureId);
    expect(wiki.reportWikiClientFailure(error, { operation: 'render_share' })).toBe(failureId);
    expect(output).toHaveBeenCalledOnce();
    expect(output.mock.calls[0]?.[0]).toContain(failureId);
    await client.flush(1_000);
    expect(outgoingEvents()).toHaveLength(2);
    expect(outgoingEvents()[1]).toMatchObject({
      tags: { 'daoyuan.app': 'wiki', 'wiki.failure_id': failureId, 'wiki.operation': 'render_share' },
      contexts: { wiki: { failureId, operation: 'render_share' } },
      exception: { values: [expect.objectContaining({ value: 'share lookup failed' })] },
    });
    expect(JSON.stringify(outgoingEvents()[1])).toContain('redis unavailable');

    wiki.writeErrorReportingPreference(false);
    raise(new Error('after opt-out'));
    await client.flush(1_000);
    expect(outgoingEvents()).toHaveLength(2);
  });

  it('sends a failure already on screen once the user opts in, under its diagnostic ID', async () => {
    const wiki = await startWiki('true');
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new TypeError('share render failed');
    const failureId = wiki.reportWikiClientFailure(error, { operation: 'render_share' });
    expect(getClient()).toBeUndefined();

    const upload = wiki.sendWikiClientFailure(error, { operation: 'render_share' });
    wiki.writeErrorReportingPreference(true);
    await expect(upload).resolves.toBe('sent');
    expect(outgoingEvents()).toHaveLength(1);
    expect(outgoingEvents()[0]).toMatchObject({
      tags: { 'daoyuan.app': 'wiki', 'wiki.failure_id': failureId, 'wiki.operation': 'render_share' },
      contexts: { wiki: { failureId, operation: 'render_share' }, client: expect.objectContaining({ userAgent: navigator.userAgent }) },
      exception: { values: [expect.objectContaining({ type: 'TypeError', value: error.message })] },
    });
    expect(output).toHaveBeenCalledOnce();

    expect(wiki.reportWikiClientFailure(error, { operation: 'render_share' })).toBe(failureId);
    await expect(wiki.sendWikiClientFailure(error, { operation: 'render_share' })).resolves.toBe('sent');
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(1);
  });

  it('sends no browser event for a server-rendered failure, which the server recorded under its digest', async () => {
    const wiki = await startWiki('true');
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    wiki.writeErrorReportingPreference(true);
    await vi.waitFor(() => expect(getClient()).toBeDefined());
    const error = Object.assign(new Error('An error occurred in the Server Components render.'), { digest: '3985550598' });

    wiki.reportWikiClientFailure(error, { operation: 'render_share' });
    await expect(wiki.sendWikiClientFailure(error, { operation: 'render_share' })).resolves.toBe('recorded');
    await getClient()!.flush(1_000);

    expect(outgoingEvents()).toEqual([]);
    expect(output).toHaveBeenCalledWith(expect.stringContaining('render digest 3985550598'), error);
  });
});
