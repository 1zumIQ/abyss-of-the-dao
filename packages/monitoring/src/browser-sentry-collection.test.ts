/** @vitest-environment jsdom */

import * as Sentry from '@sentry/browser';
import type { Envelope, ErrorEvent } from '@sentry/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createConsentedSentryFailureReporter, initializeConsentedBrowserSentry } from '@daoyuan/monitoring/browser-sentry';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { SENTRY_DATA_COLLECTION } from '@daoyuan/monitoring/sentry-collection';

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

const pageUrl = '/zh/characters?tab=cards&x-forwarded-for=203.0.113.7#entry';

beforeEach(() => {
  delivered.length = 0;
  window.localStorage.clear();
  window.history.replaceState(null, '', pageUrl);
  document.cookie = 'daoyuan_session=private-session';
  vi.spyOn(document, 'referrer', 'get').mockReturnValue('https://host.example/chat?remote-user=alice');
});

afterEach(async () => {
  await Sentry.getClient()?.close(1_000);
  Sentry.getCurrentScope().setClient(undefined);
  document.cookie = 'daoyuan_session=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  vi.restoreAllMocks();
});

it('sends consented errors with only the request data SDK 10 sent and no user, IP, cookie or telemetry data', async () => {
  writeErrorReportingPreference(true);
  // The identity sanitizer shows what the SDK itself collected.
  expect(initializeConsentedBrowserSentry({
    dsn: 'https://public@sentry.example/42',
    environment: 'production',
    sanitize: event => event,
  })).toBe(true);
  const client = Sentry.getClient()!;
  const created: string[] = [];
  client.on('beforeEnvelope', (envelope) => {
    created.push(...envelope[1].map(([header]) => header.type));
  });

  Sentry.captureException(new Error('render failed'));
  Sentry.captureMessage('profile watermark', 'warning');
  Sentry.captureException('a thrown string');
  Sentry.logger.info('private log line');
  Sentry.metrics.count('private.metric', 1);
  Sentry.startSpan({ name: 'private span' }, () => undefined);
  await client.flush(1_000);

  expect(client.getDataCollectionOptions()).toEqual(SENTRY_DATA_COLLECTION);
  // Logs, Metrics, spans and client reports are never even created.
  expect(created).toEqual(['event', 'event', 'event']);
  const events = delivered.flatMap(([, items]) => items.map(([, payload]) => payload as ErrorEvent));
  expect(events).toHaveLength(3);
  for (const event of events) {
    expect(event.user).toBeUndefined();
    expect(event.sdk?.settings?.infer_ip).toBe('never');
    expect(event.request).toEqual({
      url: 'http://localhost:3000/zh/characters?tab=cards&x-forwarded-for=[Filtered]#entry',
      headers: {
        'User-Agent': navigator.userAgent,
        Referer: 'https://host.example/chat?remote-user=[Filtered]',
      },
    });
  }
  expect(JSON.stringify(events)).not.toMatch(/private-session|203\.0\.113\.7|alice/u);
  // Synthetic stack traces stay off, so messages and non-Error values keep their SDK 10 grouping.
  expect(events[1]?.threads).toBeUndefined();
  expect(events[2]?.exception?.values?.[0]?.stacktrace).toBeUndefined();
});

it('sends no Next.js redirect, thrown or wrapped, and settles its report', async () => {
  writeErrorReportingPreference(true);
  initializeConsentedBrowserSentry({ dsn: 'https://public@sentry.example/42', environment: 'production', sanitize: event => event });
  const report = createConsentedSentryFailureReporter(() => undefined);
  const redirect = (message: string) => Object.assign(new Error(message), { digest: 'NEXT_REDIRECT;replace;/login;307;' });
  for (const error of [
    redirect('NEXT_REDIRECT'),
    redirect('Moved'),
    new Error('Navigation wrapper', { cause: redirect('Moved') }),
    new Error('NEXT_REDIRECT'),
  ]) {
    await expect(report({}, error)).resolves.toBe('rejected');
  }
  await expect(report({}, new Error('A real failure'))).resolves.toBe('accepted');
  expect(delivered).toHaveLength(1);
});
