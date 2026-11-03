import { describe, expect, it, vi } from 'vitest';
import { readRegistryResponseBytesWithinLimit } from './bounded-response';

describe('bounded Registry response cleanup', () => {
  it('rejects an oversized stream without waiting for its cancellation', async () => {
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array(3)); },
      cancel,
    }));
    await expect(readRegistryResponseBytesWithinLimit(response, 2)).rejects.toMatchObject({
      cause: expect.any(RangeError), bytesRead: 3, maximumBytes: 2,
    });
    expect(cancel).toHaveBeenCalledOnce();
    expect(response.body?.locked).toBe(false);
  });

  it('releases the body when its owner already ended before reading', async () => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream({ cancel }));
    const controller = new AbortController();
    const reason = new DOMException('Ended', 'AbortError');
    controller.abort(reason);
    await expect(readRegistryResponseBytesWithinLimit(response, 2, controller.signal)).rejects.toBe(reason);
    expect(cancel).toHaveBeenCalledWith(reason);
  });

  it('releases a pending body read on cancellation', async () => {
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const response = new Response(new ReadableStream({ cancel }));
    const controller = new AbortController();
    const reading = readRegistryResponseBytesWithinLimit(response, 2, controller.signal);
    controller.abort();
    await expect(reading).rejects.toMatchObject({ cause: controller.signal.reason });
    expect(cancel).toHaveBeenCalledOnce();
    expect(response.body?.locked).toBe(false);
  });
});
