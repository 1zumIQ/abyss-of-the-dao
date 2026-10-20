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
  const cause = new TypeError(`fetch ${signedUrl} failed: Network connection lost.`);
  return Object.assign(
    new Error(`GET ${signedUrl} returned 503`, { cause }),
    { url: signedUrl },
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
    `fetch ${redactedUrl} failed: Network connection lost.`,
    `GET ${redactedUrl} returned 503`,
  ]);
  expect(JSON.stringify(event)).toContain(redactedUrl);
  expect(JSON.stringify(event)).not.toContain(signature);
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
      });
      return new Response(null, { status: 503 });
    });

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expectRedacted(events[0]);
  });

  it('redacts a signed URL in an uncaught Worker exception and its cause', async () => {
    const { events } = recordWorkflowSentryEvents();

    await invoke(async () => { throw signedUrlFailure(); });

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expectRedacted(events[0]);
  });
});
