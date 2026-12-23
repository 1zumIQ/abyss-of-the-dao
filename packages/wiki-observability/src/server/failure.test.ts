import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { createElement, Suspense, use } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { runObservedRequest } from '@daoyuan/monitoring/response-lifecycle';
import { logWikiServerFailure, reportWikiRequestFailure } from './failure';

const sentry = vi.hoisted(() => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
vi.mock('@sentry/core', async (importOriginal) => ({ ...await importOriginal<typeof import('@sentry/core')>(), ...sentry }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const REQUEST = {
  path: '/v54/characters/%E6%85%95?code=secret',
  method: 'GET',
  rsc: true,
  prefetch: false,
  rayId: 'a4f37384a8b0067d-SJC',
};
const CONTEXT = {
  ...REQUEST,
  routerKind: 'App Router',
  routePath: '/[locale]/[version]',
  routeType: 'render',
  renderSource: 'react-server-components-payload',
  revalidateReason: undefined,
} as const;

function captureOutput() {
  return {
    errors: vi.spyOn(console, 'error').mockImplementation(() => undefined),
    warnings: vi.spyOn(console, 'warn').mockImplementation(() => undefined),
  };
}

function records(spy: ReturnType<typeof captureOutput>['errors']): Record<string, unknown>[] {
  return spy.mock.calls.map(([line]: unknown[]) => JSON.parse(String(line)) as Record<string, unknown>);
}

/** A framework render whose pending Suspense boundary keeps the stream open. */
function renderPage(pending: Promise<string>): Promise<Response> {
  function Pending() {
    return createElement('p', null, use(pending));
  }
  return runObservedRequest(async () => {
    const stream = await renderToReadableStream(
      createElement('main', null, createElement(Suspense, { fallback: 'Loading' }, createElement(Pending))),
      { onError: error => void reportWikiRequestFailure(error, CONTEXT) },
    );
    return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/x-component' } });
  });
}

async function readShell(response: Response): Promise<ReadableStream<Uint8Array>> {
  const body = response.body!;
  const reader = body.getReader();
  expect((await reader.read()).done).toBe(false);
  reader.releaseLock();
  return body;
}

describe('Wiki request error records', () => {
  it('records a reasonless downstream cancel of a render stream as a cancellation', async () => {
    const { errors, warnings } = captureOutput();
    const body = await readShell(await renderPage(new Promise(() => undefined)));

    await body.cancel();
    // React may report the abort from work scheduled by the cancel.
    await vi.waitFor(() => expect(warnings).toHaveBeenCalledOnce());

    expect(errors).not.toHaveBeenCalled();
    expect(records(warnings)).toEqual([expect.objectContaining({
      event: 'wiki_request_canceled',
      path: '/v54/characters/%E6%85%95',
      routePath: '/[locale]/[version]',
      renderSource: 'react-server-components-payload',
      rsc: true,
      rayId: 'a4f37384a8b0067d-SJC',
      responseStage: 'canceled',
      responseStatus: 200,
      cancelInitiator: 'downstream',
      cancelReason: { name: 'undefined', message: 'undefined' },
      exception: expect.objectContaining({ message: 'The render was aborted by the server without a reason.' }),
    })]);
    expect(JSON.stringify(warnings.mock.calls)).not.toContain('code=secret');
  });

  it('records the downstream cancel reason the renderer reports as a cancellation', async () => {
    const { errors, warnings } = captureOutput();
    const body = await readShell(await renderPage(new Promise(() => undefined)));
    const disconnect = Object.assign(new Error('Network connection lost.'), { retryable: true });

    await body.cancel(disconnect);
    await vi.waitFor(() => expect(warnings).toHaveBeenCalledOnce());

    expect(errors).not.toHaveBeenCalled();
    expect(records(warnings)).toEqual([expect.objectContaining({
      event: 'wiki_request_canceled',
      cancelReason: expect.objectContaining({ message: 'Network connection lost.' }),
      retryable: true,
    })]);
  });

  it('keeps the same messages as render failures outside a downstream cancel', async () => {
    const { errors, warnings } = captureOutput();
    let fail!: (error: Error) => void;
    const response = await renderPage(new Promise((_resolve, reject) => { fail = reject; }));
    const body = await readShell(response);

    fail(new Error('The render was aborted by the server without a reason.'));
    for (const reader = body.getReader(); !(await reader.read()).done;);
    const lost = await renderPage(Promise.reject(Object.assign(new Error('Network connection lost.'), { retryable: true })));
    await lost.text();

    expect(warnings).not.toHaveBeenCalled();
    expect(records(errors)).toEqual([
      expect.objectContaining({
        event: 'wiki_request_failure',
        responseStage: 'responded',
        responseStatus: 200,
        exception: expect.objectContaining({ message: 'The render was aborted by the server without a reason.' }),
      }),
      expect.objectContaining({
        event: 'wiki_request_failure',
        retryable: true,
        exception: expect.objectContaining({ message: 'Network connection lost.' }),
      }),
    ]);
    expect(records(errors)[0]).not.toHaveProperty('cancelInitiator');
  });

  it('names the failed operation and whether the response had started', async () => {
    const { errors } = captureOutput();
    const redisFailure = runFailurePhase('wiki.redis.hmget', async () => {
      throw Object.assign(new Error('Network connection lost.'), { retryable: true });
    });

    const response = await runObservedRequest(async () => {
      await redisFailure.catch(error => reportWikiRequestFailure(error, CONTEXT));
      return new Response('failed', { status: 500, headers: { 'Content-Type': 'text/html' } });
    });

    expect(response.status).toBe(500);
    expect(records(errors)).toEqual([expect.objectContaining({
      event: 'wiki_request_failure',
      responseStage: 'pending',
      phase: 'wiki.redis.hmget',
      durationMs: expect.any(Number),
      retryable: true,
    })]);
    expect(records(errors)[0]).not.toHaveProperty('responseStatus');
  });

  it('keeps a cancel that settles a pending read as canceled for later reports', async () => {
    const { errors } = captureOutput();
    let reportLate!: () => void;
    const response = await runObservedRequest(async () => {
      void new Promise<void>((resolve) => { reportLate = resolve; })
        .then(() => reportWikiRequestFailure(new Error('late render failure'), CONTEXT));
      return new Response(new ReadableStream({ pull: () => new Promise(() => undefined) }), {
        headers: { 'Content-Type': 'text/x-component' },
      });
    });
    const reader = response.body!.getReader();
    const pending = reader.read();

    await reader.cancel();
    await pending;
    reportLate();
    await vi.waitFor(() => expect(errors).toHaveBeenCalledOnce());

    expect(records(errors)).toEqual([expect.objectContaining({
      event: 'wiki_request_failure',
      responseStage: 'canceled',
      cancelInitiator: 'downstream',
    })]);
  });

  it('passes non-render responses through unchanged', async () => {
    const original = Response.json({ ok: true }, { status: 202, headers: { 'Cache-Control': 'no-store' } });

    const response = await runObservedRequest(async () => original);

    expect(response).toBe(original);
  });
});

describe('Wiki server failure records', () => {
  it('writes the shared server record with the runtime facts and the recorded phase as its stage', async () => {
    const error = new Error('alarm restore failed');
    await runFailurePhase('restore_alarm', () => Promise.reject(error)).catch(() => undefined);
    const { errors } = captureOutput();

    const failureId = logWikiServerFailure({
      event: 'wiki_catalog_pointer_alarm_restore_failure',
      operation: 'restore_wiki_catalog_pointer_alarm',
    }, error);

    expect(records(errors)).toEqual([expect.objectContaining({
      event: 'wiki_catalog_pointer_alarm_restore_failure',
      app: 'wiki',
      failureId,
      operation: 'restore_wiki_catalog_pointer_alarm',
      stage: 'restore_alarm',
      exception: expect.objectContaining({ name: 'Error', message: 'alarm restore failed' }),
    })]);
  });

  it('sends a failure nothing threw as a message named after its event', () => {
    const { errors } = captureOutput();

    const failureId = logWikiServerFailure({ event: 'wiki_image_failure', operation: 'optimize_image', providerStatus: 502 });

    expect(records(errors)).toEqual([expect.objectContaining({ event: 'wiki_image_failure', failureId })]);
    expect(sentry.captureMessage).toHaveBeenCalledExactlyOnceWith('wiki_image_failure', 'error');
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it('sends a thrown failure once, as the original exception', () => {
    const { errors } = captureOutput();
    const error = new Error('transform failed');

    const first = logWikiServerFailure({ event: 'wiki_image_failure' }, error);
    const second = logWikiServerFailure({ event: 'wiki_request_failure' }, error);

    expect(second).toBe(first);
    expect(records(errors)).toHaveLength(1);
    expect(sentry.captureException).toHaveBeenCalledExactlyOnceWith(error);
    expect(sentry.captureMessage).not.toHaveBeenCalled();
  });

  it('counts a warning in the logs only, and still sends the error it turns out to be', () => {
    const { errors, warnings } = captureOutput();
    const error = new Error('catalog read failed');

    logWikiServerFailure({ event: 'wiki_dataset_unavailable' }, undefined, 'warning');
    logWikiServerFailure({ event: 'wiki_page_refresh_fallback' }, error, 'warning');

    expect(records(warnings)).toEqual([
      expect.objectContaining({ event: 'wiki_dataset_unavailable' }),
      expect.objectContaining({ event: 'wiki_page_refresh_fallback', exception: expect.objectContaining({ message: 'catalog read failed' }) }),
    ]);
    expect(errors).not.toHaveBeenCalled();
    expect(sentry.captureMessage).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();

    logWikiServerFailure({ event: 'wiki_page_refresh_failure' }, error);

    expect(sentry.captureException).toHaveBeenCalledExactlyOnceWith(error);
  });
});
