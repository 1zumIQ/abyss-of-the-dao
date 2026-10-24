import { AUTH_FAILURE_ID_HEADER } from '@daoyuan/auth/contracts';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { createElement, Suspense, use } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { runObservedWikiRequest } from '@/platform/observability/request-lifecycle';
import { onWikiRequestError, WIKI_FAILURE_ID_HEADER } from '@/platform/observability/server-failure';

afterEach(() => vi.restoreAllMocks());

it('shares the Auth failure ID header so clients read one correlation header', () => {
  expect(WIKI_FAILURE_ID_HEADER).toBe(AUTH_FAILURE_ID_HEADER);
});

const REQUEST = {
  path: '/v54/characters/%E6%85%95?code=secret',
  method: 'GET',
  headers: { 'rsc': '1', 'cf-ray': 'a4f37384a8b0067d-SJC' },
};
const CONTEXT = {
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
  return runObservedWikiRequest(async () => {
    const stream = await renderToReadableStream(
      createElement('main', null, createElement(Suspense, { fallback: 'Loading' }, createElement(Pending))),
      { onError: error => void onWikiRequestError(error, REQUEST, CONTEXT) },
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

    const response = await runObservedWikiRequest(async () => {
      await redisFailure.catch(error => onWikiRequestError(error, REQUEST, CONTEXT));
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
    const response = await runObservedWikiRequest(async () => {
      void new Promise<void>((resolve) => { reportLate = resolve; })
        .then(() => onWikiRequestError(new Error('late render failure'), REQUEST, CONTEXT));
      return new Response(new ReadableStream({ pull: () => new Promise(() => undefined) }), {
        headers: { 'Content-Type': 'text/x-component' },
      });
    });
    const reader = response.body!.getReader();
    const pending = reader.read();

    await reader.cancel();
    await pending;
    await new Promise((resolve) => setTimeout(resolve, 0));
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

    const response = await runObservedWikiRequest(async () => original);

    expect(response).toBe(original);
  });
});
