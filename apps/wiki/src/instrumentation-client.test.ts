import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getClient, getCurrentScope } from '@sentry/browser';
import type { Envelope, ErrorEvent } from '@sentry/core';

const delivered = vi.hoisted(() => [] as Envelope[]);

vi.mock('@sentry/browser', async () => {
  const sdk = await vi.importActual<typeof import('@sentry/browser')>('@sentry/browser');
  return {
    ...sdk,
    makeFetchTransport: () => ({
      send: (envelope: Envelope) => {
        delivered.push(envelope);
        return Promise.resolve({ statusCode: 200 });
      },
      flush: () => Promise.resolve(true),
    }),
  };
});
// Vitest resolves Next's server entry; use its real browser SDK exports in jsdom.
vi.mock('@sentry/nextjs', async () => import('@sentry/browser'));

const dsn = 'https://public@sentry.example/42';

/** Loads the Wiki browser entry exactly as the framework does, with build-time inputs. */
async function startWiki(enabled: string) {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED', enabled);
  vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', dsn);
  vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WIKI_ENVIRONMENT', 'preview');
  const preference = await import('@daoyuan/monitoring/error-reporting-preference');
  const reporter = await import('@/platform/observability/client-failure');
  // eslint-disable-next-line daoyuan-boundaries/path-imports -- Loads the framework's browser entry exactly as it runs.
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
  await vi.dynamicImportSettled();
  await getClient()?.close(1_000);
  getCurrentScope().setClient(undefined);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('Wiki browser error reporting', () => {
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
    const failure = wiki.reportWikiClientFailure(new Error('local failure'), 'render_share');
    expect(output.mock.calls[0]?.[0]).toContain(failure.failureId);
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
      tags: { 'daoyuan.app': 'wiki' },
      exception: { values: [expect.objectContaining({
        type: 'TypeError',
        value: 'Asset https://cdn.example/a.json?[Redacted] failed',
      })] },
    });

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new Error('share lookup failed'), { reason: 'redis unavailable' });
    const failure = wiki.reportWikiClientFailure(error, 'render_share');
    expect(wiki.reportWikiClientFailure(error, 'render_share')).toBe(failure);
    await client.flush(1_000);
    expect(outgoingEvents()).toHaveLength(2);
    expect(outgoingEvents()[1]).toMatchObject({
      tags: { 'daoyuan.app': 'wiki', 'wiki.failure_id': failure.failureId, 'wiki.operation': 'render_share' },
      contexts: { wiki: failure },
      exception: { values: [expect.objectContaining({ value: 'share lookup failed' })] },
    });
    expect(JSON.stringify(outgoingEvents()[1])).toContain('redis unavailable');

    wiki.writeErrorReportingPreference(false);
    raise(new Error('after opt-out'));
    await client.flush(1_000);
    expect(outgoingEvents()).toHaveLength(2);
  });
});
