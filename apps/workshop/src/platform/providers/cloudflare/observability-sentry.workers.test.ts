import * as Sentry from '@sentry/cloudflare';
import type { ErrorEvent } from '@sentry/core';
import { DrizzleQueryError } from 'drizzle-orm';
import { recordFailurePhase, transferFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import {
  onWorkshopRequestError,
  registerWorkshopObservability,
  runObservedWorkshopRequest,
  workshopCloudflareSentryOptions,
} from './observability-server';
import { workshopWorkflow } from './observed-entry';

import { createWorkflowEntrypointTestContext } from '../../../../tooling/testing/cloudflare-workflow-step-harness';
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
  // SDK 11 types the result as a handler or an entrypoint class; this one is a handler.
  const worker = Sentry.withSentry<CloudflareEnv>(workshopCloudflareSentryOptions, {
    fetch() {
      registerWorkshopObservability();
      return fetch();
    },
  } satisfies ExportedHandler<CloudflareEnv>) as ExportedHandler<CloudflareEnv>;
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
  expect(JSON.stringify(event)).not.toContain(signature);
  expect(event?.contexts?.cause_2_Error).toMatchObject({
    diagnostics: { status: 503, url: redactedUrl, accessToken: '[Redacted]' },
  });
}

describe('Cloudflare Sentry delivery', () => {
  // LogTape's Sentry sink sends every record it accepts to Sentry Logs too, and SDK 11 sends Logs without `enableLogs`.
  it('sends a reported failure as an error event only, never as a Sentry Log', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { events, itemTypes } = recordWorkflowSentryEvents();

    await invoke(async () => {
      reportWorkshopServerFailure(new Error('Storage unavailable'), 'cloudflare-worker', {
        boundary: 'http', subsystem: 'registry', operation: 'get_package_count',
      });
      return new Response(null, { status: 503 });
    });

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(itemTypes).toEqual(['event']);
    expect(events[0]?.user).toBeUndefined();
    expect(events[0]?.request).toBeUndefined();
  });
});

describe('Workflow failures only the Sentry SDK sees', () => {
  it('identifies a run the Agents SDK rejects before the observed run starts', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { events, environment } = recordWorkflowSentryEvents();
    const rejection = new Error('AgentWorkflow requires __agentName');
    class ReviewWorkflow {
      constructor(readonly ctx: unknown, readonly env: unknown) {
        // As the Agents SDK does: it wraps the most derived run when the class is constructed.
        Object.getPrototypeOf(this).run = () => Promise.reject(rejection);
      }
      async run(_event: unknown, _step: unknown): Promise<unknown> { return null; }
    }
    const Observed = workshopWorkflow(ReviewWorkflow, { operation: 'run_review_workflow', subsystem: 'script_review' });
    const context = createWorkflowEntrypointTestContext();
    const workflow = new Observed(context, environment);

    await expect(workflow.run({ instanceId: 'instance-1' }, { do: vi.fn() })).rejects.toBe(rejection);

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(logged).toHaveBeenCalledOnce();
    const record = JSON.parse(String(logged.mock.calls[0]![0])) as { failureId: string };
    expect(record).toMatchObject({ boundary: 'workflow', subsystem: 'script_review', operation: 'run_review_workflow' });
    expect(events[0]?.tags).toMatchObject({
      'daoyuan.failure_id': record.failureId, 'daoyuan.operation': 'run_review_workflow',
    });
  });
});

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

  it('preserves the original database failure when rollback replaces its exception', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { events } = recordWorkflowSentryEvents();
    const cause = Object.assign(new Error(`Connection failed: ${signedUrl}`), {
      code: '08006', accessToken: 'private-original-token',
    });
    const privateAccountId = '123456789012345678';
    const original = new DrizzleQueryError(
      'select profile_id from publisher_profiles where discord_account_id = $1',
      [privateAccountId],
      cause,
    );
    recordFailurePhase(original, 'profile_prepare', 42);
    const rollback = new Error('Failed query: rollback');
    transferFailurePhase(original, rollback);

    await invoke(async () => {
      reportWorkshopServerFailure(rollback, 'cloudflare-worker', {
        boundary: 'http', subsystem: 'authoring', operation: 'get_dashboard',
      });
      return new Response(null, { status: 503 });
    });

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]?.exception?.values?.map(({ value }) => value)).toEqual([
      'Failed query: rollback',
    ]);
    expect(events[0]?.extra?.failureOrigin).toMatchObject({
      name: 'Error',
      message: 'Failed query: select profile_id from publisher_profiles where discord_account_id = $1',
      stack: expect.stringContaining('discord_account_id = $1'),
      cause: {
        message: `Connection failed: ${redactedUrl}`,
        properties: { code: '08006', accessToken: '[Redacted]' },
      },
    });
    expect(events[0]?.contexts?.workshop).toMatchObject({
      error: {
        code: '08006', phase: 'profile_prepare', durationMs: 42,
        classification: 'database_connection',
      },
    });
    expect(JSON.stringify(events)).not.toContain(signature);
    expect(JSON.stringify(events)).not.toContain('private-original-token');
    expect(JSON.stringify(events)).not.toContain(privateAccountId);
  });

  it('omits bound values when the captured exception is a Drizzle query failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { events } = recordWorkflowSentryEvents();
    const privateAccountId = '123456789012345678';
    const query = 'select profile_id from publisher_profiles where discord_account_id = $1';
    const failure = new DrizzleQueryError(query, [privateAccountId], Object.assign(
      new Error('Connection terminated unexpectedly'), { code: '08006' },
    ));

    await invoke(async () => {
      reportWorkshopServerFailure(new Error('Profile lookup failed', { cause: failure }), 'cloudflare-worker', {
        boundary: 'http', subsystem: 'authoring', operation: 'get_dashboard',
      });
      return new Response(null, { status: 503 });
    });

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]?.exception?.values?.map(({ value }) => value)).toContain(`Failed query: ${query}`);
    expect(JSON.stringify(events[0]?.contexts)).toContain('[Redacted]');
    expect(JSON.stringify(events)).not.toContain(privateAccountId);
  });
});

describe('Cloudflare framework request diagnostics', () => {
  it.each([undefined, 'stale'] as const)(
    'captures one exception with request selectors and framework context (revalidation: %s)',
    async (revalidateReason) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { events } = recordWorkflowSentryEvents();
      const error = new Error('Rendering stream was aborted');
      const path = '/workshop/drafts/example/assets';
      const request = {
        path: `${path}?token=private-query#private-fragment`,
        method: 'GET',
        headers: {
          Accept: ['text/x-component'],
          RSC: '1',
          'Next-Router-Prefetch': '1',
          'Next-Router-Segment-Prefetch': '1',
          'X-Vinext-Rsc-Render-Mode': 'prefetch-loading-shell',
          'cf-ray': 'abcdef0123456789-LAX',
          Cookie: 'session=private-cookie',
          Authorization: 'Bearer private-auth',
          'Next-Url': '/workshop?token=private-next-url',
          'Next-Router-State-Tree': 'private-router-state',
          'X-User-Input': 'private-arbitrary-header',
        },
      };
      const context = {
        routerKind: 'App Router',
        routePath: '/workshop/drafts/[draftId]/assets',
        routeType: 'render',
        renderSource: 'react-server-components-payload',
        revalidateReason,
      } as const;

      await invoke(async () => {
        await onWorkshopRequestError(error, request, context);
        await onWorkshopRequestError(error, request, context);
        return new Response(null, { status: 500 });
      });

      await vi.waitFor(() => expect(events).toHaveLength(1));
      expect(events[0]?.contexts?.next_request).toEqual({
        path,
        method: 'GET',
        ...context,
        revalidateReason: revalidateReason ?? null,
        headers: {
          accept: 'text/x-component',
          rsc: '1',
          'next-router-prefetch': '1',
          'next-router-segment-prefetch': '1',
          'x-vinext-rsc-render-mode': 'prefetch-loading-shell',
        },
      });
      expect(events[0]?.contexts?.workshop).toMatchObject({
        boundary: 'next-request',
        operation: 'handle_next_request',
        requestId: 'abcdef0123456789-LAX',
      });
      expect(JSON.stringify(events)).not.toContain('private-');
    },
  );

  describe('server-rendered errors', () => {
    // vinext stamps the render digest on the error before calling onRequestError;
    // apps/wiki/tooling/build/vinext/render-digest.test.ts holds that contract.
    const renderDigest = '3985550598';
    const request = { path: '/workshop/drafts/example', method: 'GET', headers: { 'cf-ray': 'abcdef0123456789-LAX' } };
    const context = {
      routerKind: 'App Router', routePath: '/workshop/drafts/[draftId]', routeType: 'render',
      renderSource: 'react-server-components', revalidateReason: undefined,
    } as const;

    it('records the render digest the error screen shows on the server record and its Sentry event', async () => {
      const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { events } = recordWorkflowSentryEvents();

      await invoke(async () => {
        await onWorkshopRequestError(Object.assign(new Error('Draft render failed'), { digest: renderDigest }), request, context);
        return new Response(null, { status: 500 });
      });

      await vi.waitFor(() => expect(events).toHaveLength(1));
      const [record] = output.mock.calls.map(([line]) => JSON.parse(String(line)) as { failureId?: string });
      expect(record).toMatchObject({ event: 'workshop.failure', operation: 'handle_next_request', renderDigest });
      expect(events[0]?.contexts?.workshop).toMatchObject({ failureId: record?.failureId, renderDigest });
      expect(events[0]?.tags).toMatchObject({
        'daoyuan.render_digest': renderDigest,
        'daoyuan.failure_id': record?.failureId,
      });
    });

    it('links the digest to the record of an owner that reported the error first', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const link = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      const { events } = recordWorkflowSentryEvents();
      const error = new Error('Draft storage unavailable');

      await invoke(async () => {
        const owner = reportWorkshopServerFailure(error, 'cloudflare-worker', {
          boundary: 'http', subsystem: 'authoring', operation: 'get_draft',
        });
        // The renderer gives the error its digest only after the owner reported it.
        Object.assign(error, { digest: renderDigest });
        await onWorkshopRequestError(error, request, context);
        expect(link.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown)).toEqual([{
          schemaVersion: 1,
          event: 'workshop.render_digest',
          operation: 'handle_next_request',
          failureId: owner?.failureId,
          renderDigest,
          requestId: 'abcdef0123456789-LAX',
        }]);
        return new Response(null, { status: 503 });
      });

      await vi.waitFor(() => expect(events).toHaveLength(1));
      expect(events[0]?.contexts?.workshop).toMatchObject({ operation: 'get_draft' });
    });

    it('writes no link when the framework reports its own record again', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const link = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      recordWorkflowSentryEvents();
      const error = Object.assign(new Error('Draft render failed'), { digest: renderDigest });

      await invoke(async () => {
        await onWorkshopRequestError(error, request, context);
        await onWorkshopRequestError(error, request, context);
        return new Response(null, { status: 500 });
      });

      expect(link.mock.calls.filter(([line]) => String(line).includes('workshop.render_digest'))).toEqual([]);
    });
  });

  it('keeps the original business owner when the framework reports the same error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { events } = recordWorkflowSentryEvents();
    const error = new Error('Draft storage unavailable');

    await invoke(async () => {
      reportWorkshopServerFailure(error, 'cloudflare-worker', {
        boundary: 'http', subsystem: 'authoring', operation: 'get_draft',
      });
      await onWorkshopRequestError(error, {
        path: '/workshop/drafts/example/assets', method: 'GET', headers: {},
      }, {
        routerKind: 'App Router', routePath: '/workshop/drafts/[draftId]/assets',
        routeType: 'render', revalidateReason: undefined,
      });
      return new Response(null, { status: 503 });
    });

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]?.contexts?.workshop).toMatchObject({
      boundary: 'http', subsystem: 'authoring', operation: 'get_draft',
    });
  });
});

describe('Cloudflare framework request cancellation', () => {
  const path = '/workshop/packages/mod%3Apub_v1_example.package';
  const prefetch = new Request(`https://daoyuan.example${path}?token=private-query`, {
    headers: {
      Accept: 'text/x-component',
      RSC: '1',
      'Next-Router-Prefetch': '1',
      'Next-Router-Segment-Prefetch': '1',
      'cf-ray': 'abcdef0123456789-LAX',
      Cookie: 'session=private-cookie',
    },
  });
  const frameworkRequest = {
    path: `${path}?token=private-query`,
    method: 'GET',
    headers: { rsc: '1', 'next-router-prefetch': '1', 'cf-ray': 'abcdef0123456789-LAX' },
  };
  const context = {
    routerKind: 'App Router',
    routePath: '/workshop/[locale]/packages/[packageId]',
    routeType: 'render',
    renderSource: 'react-server-components-payload',
    revalidateReason: undefined,
  } as const;

  function records(spy: { mock: { calls: unknown[][] } }): Record<string, unknown>[] {
    return spy.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
  }

  /** An observed RSC render that reports its abort like React Flight when its body is canceled. */
  async function serveRender(abort: ((reason: unknown) => unknown) | null): Promise<ReadableStream<Uint8Array>> {
    const worker = Sentry.withSentry<CloudflareEnv>(workshopCloudflareSentryOptions, {
      fetch(request) {
        registerWorkshopObservability();
        return runObservedWorkshopRequest(request as unknown as Request, async () => (
          new Response(new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('0:{}\n'));
            },
            cancel(reason) {
              if (abort !== null) void onWorkshopRequestError(abort(reason), frameworkRequest, context);
            },
          }), { status: 200, headers: { 'Content-Type': 'text/x-component' } })
        ));
      },
    } satisfies ExportedHandler<CloudflareEnv>) as ExportedHandler<CloudflareEnv>;
    const response = await worker.fetch!(
      prefetch.clone() as Parameters<NonNullable<typeof worker.fetch>>[0],
      env,
      { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext,
    );
    const body = response.body!;
    const reader = body.getReader();
    expect((await reader.read()).done).toBe(false);
    reader.releaseLock();
    return body;
  }

  it.each([
    ['the runtime disconnect reason', Object.assign(new Error('Network connection lost.'), { retryable: true }),
      (reason: unknown) => reason, expect.objectContaining({ message: 'Network connection lost.' })],
    ['a reasonless abort', undefined,
      () => new Error('The render was aborted by the server without a reason.'), { name: 'undefined', message: 'undefined' }],
  ])('records a downstream cancel reported as %s once, without a failure', async (_case, reason, abort, cancelReason) => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { events } = recordWorkflowSentryEvents();
    const body = await serveRender(abort);

    await body.cancel(reason);

    expect(errors).not.toHaveBeenCalled();
    expect(events).toHaveLength(0);
    expect(records(warnings)).toEqual([expect.objectContaining({
      event: 'workshop.request_canceled',
      operation: 'handle_next_request',
      method: 'GET',
      path,
      requestId: 'abcdef0123456789-LAX',
      headers: {
        accept: 'text/x-component',
        rsc: '1',
        'next-router-prefetch': '1',
        'next-router-segment-prefetch': '1',
      },
      responseStage: 'canceled',
      responseStatus: 200,
      cancelInitiator: 'downstream',
      cancelReason,
    })]);
    expect(JSON.stringify(warnings.mock.calls)).not.toContain('private-');
  });

  it('records a cancel the renderer never reports, such as a render kept for a cache fill', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const body = await serveRender(null);

    await body.cancel();

    expect(records(warnings)).toEqual([expect.objectContaining({
      event: 'workshop.request_canceled',
      cancelReason: { name: 'undefined', message: 'undefined' },
    })]);
  });

  it('keeps the same message raised outside a downstream cancel as a render failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { events } = recordWorkflowSentryEvents();
    const lost = Object.assign(new Error('Network connection lost.'), { retryable: true });

    await invoke(async () => runObservedWorkshopRequest(prefetch.clone() as unknown as Request, async () => {
      await onWorkshopRequestError(lost, frameworkRequest, context);
      return new Response(null, { status: 500 });
    }));

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(warnings).not.toHaveBeenCalled();
    expect(events[0]?.contexts?.next_request).toMatchObject({
      path,
      routePath: '/workshop/[locale]/packages/[packageId]',
      responseStage: 'pending',
    });
    expect(events[0]?.contexts?.next_request).not.toHaveProperty('cancelInitiator');
  });
});
