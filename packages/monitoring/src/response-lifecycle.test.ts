import { describe, expect, it, vi } from 'vitest';

import {
  isDownstreamRenderCancellation,
  readResponseLifecycle,
  runObservedRequest,
} from '@daoyuan/monitoring/response-lifecycle';

/** A render body that stays open until its consumer cancels it. */
function openRender(onCancel: (reason: unknown) => void): Response {
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('shell'));
    },
    cancel: onCancel,
  }), { status: 200, headers: { 'Content-Type': 'text/x-component' } });
}

async function readShell(response: Response): Promise<ReadableStream<Uint8Array>> {
  const body = response.body!;
  const reader = body.getReader();
  expect((await reader.read()).done).toBe(false);
  reader.releaseLock();
  return body;
}

describe('observed framework responses', () => {
  it('reports a downstream cancel once, before the renderer sees it', async () => {
    const order: string[] = [];
    const onDownstreamCancel = vi.fn(() => void order.push('observer'));
    const disconnect = Object.assign(new Error('Network connection lost.'), { retryable: true });
    let rendererSaw: boolean | undefined;
    const response = await runObservedRequest(async () => openRender(() => {
      order.push('renderer');
      rendererSaw = isDownstreamRenderCancellation(disconnect);
    }), { onDownstreamCancel });

    await (await readShell(response)).cancel(disconnect);

    expect(order).toEqual(['observer', 'renderer']);
    expect(rendererSaw).toBe(true);
    expect(onDownstreamCancel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      responseStage: 'canceled',
      responseStatus: 200,
      cancelInitiator: 'downstream',
      cancelReason: expect.objectContaining({ message: 'Network connection lost.' }),
      cancelAfterMs: expect.any(Number),
    }));
  });

  it('still cancels the render when the cancel observer throws', async () => {
    const renderer = vi.fn();
    const response = await runObservedRequest(async () => openRender(renderer), {
      onDownstreamCancel() {
        throw new Error('diagnostic failure');
      },
    });

    await (await readShell(response)).cancel();

    expect(renderer).toHaveBeenCalledOnce();
  });

  it('does not report a drained render body as canceled', async () => {
    const onDownstreamCancel = vi.fn();
    let facts: ReturnType<typeof readResponseLifecycle>;
    const response = await runObservedRequest(async () => new Response('done', {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }), { onDownstreamCancel });

    expect(await response.text()).toBe('done');
    await runObservedRequest(async () => {
      facts = readResponseLifecycle();
      return new Response(null);
    });

    expect(onDownstreamCancel).not.toHaveBeenCalled();
    expect(facts!).toEqual({ responseStage: 'pending', elapsedMs: expect.any(Number) });
  });
});
