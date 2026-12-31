import { describe, expect, it, vi } from 'vitest';
import { readRegistryResponseBytesWithinLimit } from './bounded-response';

describe('bounded Registry response cleanup', () => {
  it.each([3, 4, 5])('returns the bytes actually read across chunks when the signed length is %i', async (signedBytes) => {
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Uint8Array.of(1, 2));
        controller.enqueue(Uint8Array.of(3, 4));
        controller.close();
      },
    }), { headers: { 'Content-Length': '2', 'Content-Encoding': 'br' } });

    await expect(readRegistryResponseBytesWithinLimit(response, 8, undefined, signedBytes))
      .resolves.toEqual(Uint8Array.of(1, 2, 3, 4));
  });

  it('rejects an oversized stream without waiting for its cancellation', async () => {
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array(3)); },
      cancel,
    }));
    await expect(readRegistryResponseBytesWithinLimit(response, 2)).rejects.toMatchObject({
      reason: 'response-oversized', bytesRead: 3, maximumBytes: 2,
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

  it.each([
    // An encoded body declares its compressed length, which proves nothing about the decoded bytes.
    ['an encoded body', { 'Content-Encoding': 'br' }, undefined, 'read'],
    ['an encoded body whose declared length is the signed one', { 'Content-Encoding': 'br' }, 4, 'interrupted'],
    ['an unencoded body', {}, undefined, 'interrupted'],
  ] as const)('settles %s that ends short of its declared length', async (_label, headers, signedBytes, outcome) => {
    const response = new Response(new Uint8Array(3), { headers: { ...headers, 'Content-Length': '4' } });
    const reading = readRegistryResponseBytesWithinLimit(response, 8, undefined, signedBytes);
    if (outcome === 'read') await expect(reading).resolves.toHaveLength(3);
    else await expect(reading).rejects.toMatchObject({ reason: 'response-interrupted', declaredBytes: 4, bytesRead: 3 });
  });

  it('releases a pending body read on cancellation', async () => {
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const response = new Response(new ReadableStream({ cancel }));
    const controller = new AbortController();
    const reading = readRegistryResponseBytesWithinLimit(response, 2, controller.signal);
    controller.abort();
    await expect(reading).rejects.toMatchObject({ reason: 'response-interrupted', cause: controller.signal.reason });
    expect(cancel).toHaveBeenCalledOnce();
    expect(response.body?.locked).toBe(false);
  });
});
