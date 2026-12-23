import * as Sentry from '@sentry/cloudflare';
import { parseEnvelope, type ErrorEvent } from '@sentry/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SENTRY_DATA_COLLECTION } from '@daoyuan/monitoring/sentry-collection';
import { WikiDatasetNotListedError, WikiDatasetUnavailableError } from '@daoyuan/data/dataset-reader';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';
import { dispatchWeeklyCronRevalidation } from '@/platform/applause/cron-revalidate';
import { onRequestError } from '@/instrumentation';

import { wikiCloudflareSentryOptions } from './observability';

const DSN = 'https://public@sentry.example/42';
const ENABLED = { DAOYUAN_ENVIRONMENT: 'preview', DAOYUAN_WIKI_SENTRY_ENABLED: 'true', SENTRY_DSN: DSN };
const signature = 'X-Amz-Signature=0123456789abcdef';
const signedUrl = `https://assets.example/images/a.png?${signature}`;

vi.mock('next/cache', () => ({ cacheLife: vi.fn(), revalidatePath: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

function recordSentryEvents(): ErrorEvent[] {
  const events: ErrorEvent[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    for (const [header, payload] of parseEnvelope(init?.body as string | Uint8Array)[1]) {
      if (header.type === 'event') events.push(payload as ErrorEvent);
    }
    return new Response(null, { status: 200 });
  });
  return events;
}

async function invoke(
  environment: Readonly<Record<string, string>>,
  fetch: () => Promise<Response>,
): Promise<void> {
  // The test tsconfig has no Workers globals; the handler shape is all that matters here.
  const worker = Sentry.withSentry(wikiCloudflareSentryOptions, { fetch }) as unknown as Readonly<{
    fetch(request: Request, environment: unknown, context: unknown): Promise<Response>;
  }>;
  const waits: Promise<unknown>[] = [];
  await Promise.resolve(worker.fetch(
    new Request('https://wiki.example/zh'),
    environment,
    { waitUntil: (promise: Promise<unknown>) => waits.push(promise), passThroughOnException() {}, props: {} },
  )).catch(() => undefined);
  await Promise.all(waits);
}

describe('wiki Cloudflare Sentry gating', () => {
  it.each([
    [{}],
    [{ SENTRY_DSN: DSN }],
    [{ DAOYUAN_WIKI_SENTRY_ENABLED: 'false', SENTRY_DSN: DSN }],
    [{ DAOYUAN_WIKI_SENTRY_ENABLED: 'true' }],
    [{ DAOYUAN_WIKI_SENTRY_ENABLED: 'true', SENTRY_DSN: 'https://public@sentry.example/42?x=1' }],
    // Local development shares the Preview DSN but never reports.
    [{ ...ENABLED, DAOYUAN_ENVIRONMENT: 'development' }],
  ])('stays disabled without the flag and a valid DSN, or in development: %j', (environment) => {
    expect(wikiCloudflareSentryOptions(environment)).toMatchObject({ enabled: false, defaultIntegrations: false });
    expect(wikiCloudflareSentryOptions(environment)).not.toHaveProperty('dsn');
  });

  it('enables the error-only reporter with both Worker variables', () => {
    expect(wikiCloudflareSentryOptions(ENABLED)).toMatchObject({
      dsn: DSN,
      environment: 'preview',
      dataCollection: SENTRY_DATA_COLLECTION,
      defaultIntegrations: false,
      tracePropagationTargets: [],
      cacheClient: false,
    });
  });

  it('writes the failure record but sends nothing while disabled', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const events = recordSentryEvents();

    await invoke({}, async () => {
      logWikiServerFailure({ event: 'wiki_image_failure', stage: 'transform' }, new Error('boom'));
      return new Response(null, { status: 502 });
    });

    expect(JSON.parse(String(error.mock.calls[0]?.[0]))).toMatchObject({
      event: 'wiki_image_failure', stage: 'transform', failureId: expect.any(String),
    });
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });
});

describe('wiki Cloudflare Sentry events', () => {
  it('separates owners of the same transport error without grouping by request identity', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const events = recordSentryEvents();
    const attempts = [
      { event: 'wiki_request_failure', operation: 'handle_next_request', message: 'Network connection lost.' },
      { event: 'notification_failure', operation: 'socket_account', message: 'Network connection lost.' },
      { event: 'notification_failure', operation: 'socket_account', message: 'Network connection lost.' },
      { event: 'wiki_request_failure', operation: 'handle_next_request', message: 'The render was aborted by the server without a reason.' },
    ];

    for (const { message, ...owner } of attempts) {
      await invoke(ENABLED, async () => {
        logWikiServerFailure(owner, new Error(message));
        return new Response(null, { status: 503 });
      });
    }

    await vi.waitFor(() => expect(events).toHaveLength(4));
    expect(events[0]?.fingerprint).toEqual([
      '{{ default }}', 'wiki', 'cloudflare-worker', 'wiki_request_failure', 'handle_next_request',
      'network-connection-lost',
    ]);
    expect(events[1]?.fingerprint).toEqual([
      '{{ default }}', 'wiki', 'cloudflare-worker', 'notification_failure', 'socket_account',
      'network-connection-lost',
    ]);
    expect(events[2]?.fingerprint).toEqual(events[1]?.fingerprint);
    expect(events[2]?.tags?.['wiki.failure_id']).not.toBe(events[1]?.tags?.['wiki.failure_id']);
    expect(events[3]?.fingerprint).toEqual([
      '{{ default }}', 'wiki', 'cloudflare-worker', 'wiki_request_failure', 'handle_next_request',
      'render-aborted',
    ]);
    expect(events.map(event => event.exception?.values?.at(-1)?.value))
      .toEqual(attempts.map(({ message }) => message));
  });

  it('sends a failure record with its original error, labels and redacted signed URLs', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const events = recordSentryEvents();
    const failure = Object.assign(
      new Error(`GET ${signedUrl} returned 503`, { cause: new TypeError('Network connection lost.') }),
      { url: signedUrl },
    );

    await invoke(ENABLED, async () => {
      logWikiServerFailure({
        event: 'wiki_image_failure',
        stage: 'source_response',
        assetPath: '/images/a.png',
        exception: { name: 'Error' },
      }, failure);
      return new Response(null, { status: 502 });
    });

    await vi.waitFor(() => expect(events).toHaveLength(1));
    const [event] = events;
    expect(error).toHaveBeenCalledOnce();
    const { failureId } = JSON.parse(String(error.mock.calls[0]?.[0])) as { failureId: string };
    expect(event?.tags?.['wiki.failure_id']).toBe(failureId);
    expect(event?.environment).toBe('preview');
    expect(event?.tags).toMatchObject({
      'daoyuan.app': 'wiki',
      'wiki.event': 'wiki_image_failure',
      'wiki.stage': 'source_response',
      // The shared pivots carry the same identity as every other app's events.
      'daoyuan.failure_id': failureId,
      'daoyuan.stage': 'source_response',
    });
    expect(event?.contexts?.wiki).toMatchObject({
      event: 'wiki_image_failure',
      stage: 'source_response',
      assetPath: '/images/a.png',
    });
    expect(event?.fingerprint).toEqual([
      '{{ default }}', 'wiki', 'cloudflare-worker', 'wiki_image_failure', 'source_response',
    ]);
    expect(event?.exception?.values?.map(({ value }) => value)).toEqual([
      'Network connection lost.',
      'GET https://assets.example/images/a.png?[Redacted] returned 503',
    ]);
    expect(JSON.stringify(event)).not.toContain(signature);
    expect(event?.request?.headers).toBeUndefined();
    // Relay must not attribute the event to the Worker's egress address.
    expect(event?.user?.ip_address).toBeUndefined();
    expect(event?.sdk?.settings?.infer_ip).toBe('never');
  });

  it('sends a Worker error alone, without the request, its body, the client address or telemetry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const items: Array<Readonly<{ type: string; payload: unknown }>> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      for (const [header, payload] of parseEnvelope(init?.body as string | Uint8Array)[1]) {
        items.push({ type: header.type, payload });
      }
      return new Response(null, { status: 200 });
    });
    const worker = Sentry.withSentry(wikiCloudflareSentryOptions, {
      async fetch() {
        // A body read for Sentry would appear here before the handler runs.
        const metadata = Sentry.getIsolationScope().getScopeData().sdkProcessingMetadata as {
          normalizedRequest?: { data?: unknown };
        };
        expect(metadata.normalizedRequest).toBeDefined();
        expect(metadata.normalizedRequest?.data).toBeUndefined();
        expect(Sentry.getClient()?.getDataCollectionOptions()).toEqual(SENTRY_DATA_COLLECTION);
        Sentry.logger.info('private log line');
        Sentry.metrics.count('private.metric', 1);
        Sentry.startSpan({ name: 'private span' }, () => undefined);
        logWikiServerFailure({ event: 'wiki_request_failure', operation: 'handle_next_request' }, new Error('render failed'));
        return new Response(null, { status: 500 });
      },
    }) as unknown as Readonly<{
      fetch(request: Request, environment: unknown, context: unknown): Promise<Response>;
    }>;
    const waits: Promise<unknown>[] = [];

    await worker.fetch(
      new Request('https://wiki.example/zh/edit?draft=private-draft', {
        method: 'POST',
        headers: {
          cookie: 'daoyuan_session=private-session',
          'x-forwarded-for': '203.0.113.7',
          'user-agent': 'private-agent',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ text: 'private draft body' }),
      }),
      ENABLED,
      { waitUntil: (promise: Promise<unknown>) => waits.push(promise), passThroughOnException() {}, props: {} },
    );
    await Promise.all(waits);

    expect(items.map(({ type }) => type)).toEqual(['event']);
    const event = items[0]!.payload as ErrorEvent;
    expect(event.exception?.values?.at(-1)?.value).toBe('render failed');
    expect(event.request).toBeUndefined();
    expect(event.user).toBeUndefined();
    expect(event.sdk?.settings?.infer_ip).toBe('never');
    expect(JSON.stringify(event)).not.toMatch(/private-(session|agent|draft)|203\.0\.113\.7/u);
  });

  it('sends a failure nothing threw as a labelled message and keeps a warning out of Sentry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const events = recordSentryEvents();

    await invoke(ENABLED, async () => {
      logWikiServerFailure({ event: 'applause_api_failure', stage: 'write-limit' }, undefined, 'warning');
      logWikiServerFailure({ event: 'wiki_image_failure', operation: 'optimize_image', stage: 'source_response' });
      return new Response(null, { status: 502 });
    });

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]).toMatchObject({
      message: 'wiki_image_failure',
      level: 'error',
      fingerprint: ['{{ default }}', 'wiki', 'cloudflare-worker', 'wiki_image_failure', 'optimize_image', 'source_response'],
      tags: { 'daoyuan.app': 'wiki', 'wiki.stage': 'source_response' },
    });
  });

  it('sends uncaught Worker exceptions and framework request errors tagged as wiki', async () => {
    const events = recordSentryEvents();
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const cause = new TypeError('Render dependency disconnected');

    await invoke(ENABLED, async () => { throw new Error('uncaught'); });
    await invoke(ENABLED, async () => {
      await onRequestError(
        new Error('render failed', { cause }),
        { path: '/zh/characters?code=secret', method: 'GET', headers: {} },
        { routerKind: 'App Router', routePath: '/[locale]/characters', routeType: 'render', renderSource: 'react-server-components', revalidateReason: undefined },
      );
      return new Response(null, { status: 500 });
    });

    await vi.waitFor(() => expect(events).toHaveLength(2));
    expect(events.map(event => event.tags?.['daoyuan.app'])).toEqual(['wiki', 'wiki']);
    expect(events[0]?.exception?.values?.at(-1)?.value).toBe('uncaught');
    expect(events[1]?.tags?.['wiki.operation']).toBe('handle_next_request');
    expect(events[1]?.contexts?.wiki).toMatchObject({
      method: 'GET',
      routerKind: 'App Router',
      routePath: '/[locale]/characters',
      routeType: 'render',
    });
    expect(events[1]?.exception?.values).toEqual(expect.arrayContaining([
      expect.objectContaining({ value: cause.message }),
    ]));
    expect(JSON.parse(String(output.mock.calls[0]?.[0]))).toMatchObject({
      event: 'wiki_request_failure',
      exception: { message: 'render failed', cause: { message: cause.message } },
    });
    expect(JSON.stringify(events[1])).not.toContain('code=secret');
  });

  it('groups one unusable Dataset resource across pages and keeps each page as context', async () => {
    const events = recordSentryEvents();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fortuneIndex = () => new WikiDatasetUnavailableError('Unusable fortune-index resource', {
      key: `wiki:resource:${'a'.repeat(64)}`, reason: 'undecodable', resource: 'fortune-index',
    });
    const failures = [
      { path: '/zh/v56/lore', routePath: '/[locale]/[version]/lore', error: new WikiDatasetNotListedError('builtin:v56') },
      { path: '/zh/v55/characters', routePath: '/[locale]/[version]/characters', error: new WikiDatasetNotListedError('builtin:v55') },
      // A page may wrap the reader's error; the group still names the reader's failure.
      { path: '/zh/v56/fortunes', routePath: '/[locale]/[version]/fortunes', error: new Error('render failed', { cause: fortuneIndex() }) },
    ];

    for (const { error, path, routePath } of failures) {
      await invoke(ENABLED, async () => {
        await onRequestError(
          error,
          { path, method: 'GET', headers: {} },
          { routerKind: 'App Router', routePath, routeType: 'render', renderSource: 'react-server-components', revalidateReason: undefined },
        );
        return new Response(null, { status: 500 });
      });
    }

    await vi.waitFor(() => expect(events).toHaveLength(3));
    const notListed = ['wiki', 'component', 'wiki_dataset', 'not-listed', 'dataset'];
    expect(events.map(({ fingerprint }) => fingerprint)).toEqual([
      notListed, notListed, ['wiki', 'component', 'wiki_dataset', 'undecodable', 'fortune-index'],
    ]);
    expect(events.map(({ contexts }) => contexts?.wiki)).toMatchObject(failures.map(({ path, routePath }) => ({ path, routePath })));
    expect(events[2]?.tags).toMatchObject({ 'daoyuan.component': 'wiki_dataset', 'daoyuan.operation': 'handle_next_request' });
  });

  it('writes one record and event for an error two owners report, under one ID', async () => {
    const events = recordSentryEvents();
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('store lost');
    const failureIds: string[] = [];

    await invoke(ENABLED, async () => {
      failureIds.push(logWikiServerFailure({ event: 'wiki_image_failure', operation: 'optimize_image' }, error));
      failureIds.push(logWikiServerFailure({ event: 'wiki_request_failure', operation: 'handle_next_request' }, error));
      return new Response(null, { status: 500 });
    });

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(output).toHaveBeenCalledOnce();
    expect(failureIds[1]).toBe(failureIds[0]);
    expect(events[0]?.tags).toMatchObject({ 'wiki.failure_id': failureIds[0], 'wiki.operation': 'optimize_image' });
  });

  it('records the render digest the error screen shows on the request record and its Sentry event', async () => {
    const events = recordSentryEvents();
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // vinext stamps the render digest on the error before calling onRequestError;
    // tooling/build/vinext/render-digest.test.ts holds that contract.
    const renderDigest = '3985550598';

    await invoke(ENABLED, async () => {
      await onRequestError(
        Object.assign(new Error('render failed'), { digest: renderDigest }),
        { path: '/zh/characters', method: 'GET', headers: { rsc: '1' } },
        { routerKind: 'App Router', routePath: '/[locale]/characters', routeType: 'render', renderSource: 'react-server-components-payload', revalidateReason: undefined },
      );
      return new Response(null, { status: 500 });
    });

    await vi.waitFor(() => expect(events).toHaveLength(1));
    const record = JSON.parse(String(output.mock.calls[0]?.[0])) as { failureId: string };
    expect(record).toMatchObject({ event: 'wiki_request_failure', renderDigest });
    expect(events[0]?.tags).toMatchObject({
      'daoyuan.render_digest': renderDigest,
      'daoyuan.failure_id': record.failureId,
    });
  });
});

describe('wiki Cron failures in Sentry', () => {
  it('sends a failed weekly pass once though the pass rethrows the error it recorded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const events = recordSentryEvents();
    // The Worker's own Sentry options: no default integrations, so no dedupe integration.
    const worker = Sentry.withSentry(wikiCloudflareSentryOptions, {
      scheduled: async () => {
        await dispatchWeeklyCronRevalidation('https://wiki.internal', async () => { throw new TypeError('dispatch failed'); }, {
          env: { APPLAUSE_CRON_TOKEN: 'cron-token' },
          scheduledTime: Date.UTC(2026, 11, 6, 16),
        });
      },
    }) as unknown as Readonly<{ scheduled(controller: unknown, environment: unknown, context: unknown): Promise<void> }>;
    const waits: Promise<unknown>[] = [];

    await expect(worker.scheduled(
      { cron: '0 16 * * 0', scheduledTime: Date.UTC(2026, 11, 6, 16) },
      ENABLED,
      { waitUntil: (promise: Promise<unknown>) => waits.push(promise), passThroughOnException() {}, props: {} },
    )).rejects.toBeInstanceOf(TypeError);
    await Promise.all(waits);

    expect(events).toHaveLength(1);
    expect(events[0]?.tags).toMatchObject({ 'wiki.event': 'applause_cron_failure' });
  });
});
