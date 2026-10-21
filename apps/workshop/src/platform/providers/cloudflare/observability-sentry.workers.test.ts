import * as Sentry from '@sentry/cloudflare';
import type { ErrorEvent } from '@sentry/core';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { reportWorkshopServerFailure } from '@/platform/observability/server';
import {
  registerWorkshopObservability,
  workshopCloudflareSentryOptions,
} from '@/platform/providers/cloudflare/observability';

import { recordWorkflowSentryEvents } from '../../../../tooling/testing/workflow-sentry-transport';

const signature = 'X-Amz-Signature=0123456789abcdef';
const signedUrl = `https://account.r2.cloudflarestorage.com/private/object.json?X-Amz-Credential=key&${signature}`;
const redactedUrl = 'https://account.r2.cloudflarestorage.com/private/object.json?[Redacted]';

afterEach(() => vi.restoreAllMocks());

/** A storage failure whose message, cause and own property each carry the signed URL. */
function signedUrlFailure(): Error {
  const provider = Object.assign(new Error('Storage unavailable'), {
    diagnostics: { status: 503, url: signedUrl, accessToken: 'provider-secret' },
  });
  const cause = new TypeError(`fetch ${signedUrl} failed: Network connection lost.`, { cause: provider });
  return Object.assign(
    new Error(`GET ${signedUrl} returned 503`, { cause }),
    { url: signedUrl, diagnostics: { provider: 'r2', pathname: 'private/object.json' } },
  );
}

async function invoke(fetch: () => Promise<Response>): Promise<void> {
  const worker = Sentry.withSentry<CloudflareEnv>(workshopCloudflareSentryOptions, {
    fetch() {
      registerWorkshopObservability();
      return fetch();
    },
  } satisfies ExportedHandler<CloudflareEnv>);
  const waits: Promise<unknown>[] = [];
  await Promise.resolve(worker.fetch!(
    new Request('https://daoyuan.example/workshop') as Parameters<NonNullable<typeof worker.fetch>>[0],
    env,
    { waitUntil: (promise: Promise<unknown>) => waits.push(promise), passThroughOnException() {}, props: {} } as unknown as ExecutionContext,
  )).catch(() => undefined);
  await Promise.all(waits);
}

function expectRedacted(event: ErrorEvent | undefined): void {
  expect(event?.exception?.values?.map(({ value }) => value)).toEqual([
    'Storage unavailable',
    `fetch ${redactedUrl} failed: Network connection lost.`,
    `GET ${redactedUrl} returned 503`,
  ]);
  expect(JSON.stringify(event)).toContain(redactedUrl);
  expect(JSON.stringify(event)).not.toContain(signature);
  expect(event?.contexts?.cause_2_Error).toMatchObject({
    diagnostics: { status: 503, url: redactedUrl, accessToken: '[Redacted]' },
  });
}

describe('Cloudflare Sentry URL query redaction', () => {
  it('redacts a signed URL in a reported failure, its cause and its properties', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { events } = recordWorkflowSentryEvents();

    await invoke(async () => {
      reportWorkshopServerFailure(signedUrlFailure(), 'cloudflare-worker', {
        boundary: 'http',
        subsystem: 'registry',
        operation: 'get_package_count',
        httpStatus: 503,
        httpCode: 'SERVICE_UNAVAILABLE',
        requestId: '0123456789abcdef',
        workItemId: 'publication_1',
      });
      return new Response(null, { status: 503 });
    });

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expectRedacted(events[0]);
    expect(events[0]?.tags).toMatchObject({
      'daoyuan.app': 'workshop', 'daoyuan.runtime': 'cloudflare-worker',
      'workshop.request_id': '0123456789abcdef', 'workshop.work_item_id': 'publication_1',
      'workshop.http_status': '503', 'workshop.http_code': 'SERVICE_UNAVAILABLE',
    });
    expect(events[0]?.contexts?.Error).toMatchObject({
      diagnostics: { provider: 'r2', pathname: 'private/object.json' },
    });
    expect(events[0]?.extra).not.toHaveProperty('failure');
    expect(events[0]?.contexts?.workshop).toMatchObject({ workItemId: 'publication_1' });
  });

  it('redacts a signed URL in an uncaught Worker exception and its cause', async () => {
    const { events } = recordWorkflowSentryEvents();

    await invoke(async () => { throw signedUrlFailure(); });

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expectRedacted(events[0]);
    expect(events[0]?.tags).toMatchObject({
      'daoyuan.app': 'workshop', 'daoyuan.runtime': 'cloudflare-worker',
    });
  });
});
