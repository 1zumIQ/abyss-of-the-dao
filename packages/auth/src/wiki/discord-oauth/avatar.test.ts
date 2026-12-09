import { describe, expect, it, vi } from 'vitest';

import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import { createDiscordAvatarProxy } from './avatar';
import { DiscordProviderError } from './discord';

const fetchDiscordAvatar = createDiscordAvatarProxy({
  'Cache-Control': 'private, no-store',
  'Cloudflare-CDN-Cache-Control': 'no-store',
});

const IDENTITY = {
  id: '123456789012345678',
  avatarHash: 'a_abcdef123456',
};

describe('Discord avatar proxy', () => {
  it.each([
    ['sends no headers', false],
    ['sends headers and then stalls its body', true],
  ])('times out a provider that %s and cancels its request', async (_case, headers) => {
    const test = makeTestRunner();
    const signals: AbortSignal[] = [];
    const fetchImpl = vi.fn<typeof fetch>((_input, init) => {
      const signal = init!.signal!;
      signals.push(signal);
      if (!headers) return new Promise<Response>(() => undefined);
      // The body ends only when the request is aborted.
      return Promise.resolve(new Response(new ReadableStream({
        start(controller) {
          signal.addEventListener('abort', () => controller.error(signal.reason), { once: true });
        },
      }), { status: 200, headers: { 'Content-Type': 'image/webp' } }));
    });
    const proxy = createDiscordAvatarProxy({ 'Cache-Control': 'private, no-store' }, test.runner);
    const pending = proxy(IDENTITY, fetchImpl).catch((error: unknown) => error);

    await test.advance('4999 millis');
    expect(signals[0]?.aborted).toBe(false);
    await test.advance('1 millis');

    const error = await pending;
    expect(error).toBeInstanceOf(DiscordProviderError);
    // Failure reports record the error type; a timeout keeps the platform's name.
    expect(error).toMatchObject({ request: 'avatar', reason: 'timeout', name: 'TimeoutError' });
    expect(signals[0]?.aborted).toBe(true);
    await test.dispose();
  });

  it('returns a bounded private image response', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Content-Length': '3',
      },
    }));

    const response = await fetchDiscordAvatar(IDENTITY, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
      `https://cdn.discordapp.com/avatars/${IDENTITY.id}/${IDENTITY.avatarHash}.webp?size=128`,
      expect.objectContaining({ cache: 'no-store' }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Content-Type')).toBe('image/webp');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('reports a missing provider image as an unavailable avatar', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('Not Found', {
      status: 404,
      headers: { 'Content-Type': 'text/plain' },
    }));

    const response = await fetchDiscordAvatar(IDENTITY, fetchImpl);

    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(response.body).toBeNull();
  });

  it.each([403, 500])('reports a provider %i response as an upstream failure', async (status) => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status }));

    await expect(fetchDiscordAvatar(IDENTITY, fetchImpl)).resolves.toMatchObject({ status: 502 });
  });

  it('rejects a provider response that is not an image', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('<html></html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    }));

    await expect(fetchDiscordAvatar(IDENTITY, fetchImpl)).resolves.toMatchObject({ status: 502 });
  });

  it('rejects an oversized provider response', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Content-Length': String(1024 * 1024 + 1),
      },
    }));

    await expect(fetchDiscordAvatar(IDENTITY, fetchImpl)).resolves.toMatchObject({ status: 502 });
  });

  it('stops reading a provider body without a length at the size limit', async () => {
    const chunkBytes = 64 * 1024;
    let served = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (served >= 2 * 1024 * 1024) {
          controller.close();
          return;
        }
        served += chunkBytes;
        controller.enqueue(new Uint8Array(chunkBytes));
      },
    }, { highWaterMark: 0 }); // Pull only on read, so `served` counts what was read.
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'image/webp' },
    }));

    const response = await fetchDiscordAvatar(IDENTITY, fetchImpl);

    expect(response.status).toBe(502);
    expect(served).toBeLessThanOrEqual(1024 * 1024 + chunkBytes);
  });

  it('cancels the provider body it refuses', async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    });
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    }));

    const response = await fetchDiscordAvatar(IDENTITY, fetchImpl);

    expect(response.status).toBe(502);
    expect(cancelled).toBe(true);
  });
});
