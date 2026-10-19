import { describe, expect, it, vi } from 'vitest';

import {
  runWorkshopConsumerRevalidationSmoke,
} from './consumer-revalidation-smoke';

const PUBLIC_ORIGIN = 'https://preview.example';
const PUBLIC_URL = `${PUBLIC_ORIGIN}/workshop`;

function cacheResponse(
  cacheStatus: string,
  ray: string,
  overrides: Readonly<{
    contentType?: string;
    status?: number;
    zone?: string;
    responseStoreStatus?: string;
  }> = {},
): Response {
  return new Response(overrides.contentType === 'text/x-component'
    ? '0:{"title":"Workshop"}\n'
    : '<!doctype html><title>Workshop</title>', {
    status: overrides.status ?? 200,
    headers: {
      'CF-Cache-Status': cacheStatus,
      'CF-Ray': ray,
      'Content-Type': overrides.contentType ?? 'text/html; charset=utf-8',
      'X-Daoyuan-Zone': overrides.zone ?? 'workshop',
      ...(overrides.responseStoreStatus ? { 'X-Vinext-Cache': overrides.responseStoreStatus } : {}),
    },
  });
}

function sequenceFetch(responses: readonly Response[]) {
  let index = 0;
  return vi.fn<typeof fetch>(async () => {
    const response = responses[index];
    index += 1;
    if (!response) throw new Error('Unexpected public probe');
    return response;
  });
}

describe('Workshop consumer revalidation smoke', () => {
  it('verifies full RSC navigation invalidation independently of HTML', async () => {
    const fetchImplementation = sequenceFetch(['HIT', 'MISS', 'HIT'].map((status, index) => (
      cacheResponse('DYNAMIC', `f${index}-NRT`, {
        contentType: 'text/x-component', responseStoreStatus: status,
      })
    )));

    const result = await runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      representation: 'rsc',
      publish: async () => undefined,
      fetchImplementation,
      wait: async () => undefined,
    });

    expect(result.url).toBe(`${PUBLIC_URL}?_rsc`);
    expect([result.baseline.cacheStatus, result.invalidation.cacheStatus, result.refill.cacheStatus])
      .toEqual(['HIT', 'MISS', 'HIT']);
    const headers = new Headers(fetchImplementation.mock.calls[0]?.[1]?.headers);
    expect(headers.get('accept')).toBe('text/x-component');
    expect(headers.get('rsc')).toBe('1');
    expect(headers.has('next-router-state-tree')).toBe(false);
  });

  it('rejects an HTML cache HIT when probing RSC before publishing', async () => {
    const publish = vi.fn(async () => undefined);
    await expect(runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      representation: 'rsc',
      publish,
      fetchImplementation: sequenceFetch([cacheResponse('HIT', 'a1-SJC')]),
      wait: async () => undefined,
    })).rejects.toThrow('expected text/x-component');
    expect(publish).not.toHaveBeenCalled();
  });

  it('observes Response Store while the outer Worker remains uncached', async () => {
    const result = await runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish: async () => undefined,
      fetchImplementation: sequenceFetch(['HIT', 'MISS', 'HIT'].map((responseStoreStatus, index) => (
        cacheResponse('DYNAMIC', `f${index}-NRT`, { responseStoreStatus })
      ))),
      wait: async () => undefined,
    });
    expect([result.baseline.cacheStatus, result.invalidation.cacheStatus, result.refill.cacheStatus])
      .toEqual(['HIT', 'MISS', 'HIT']);
  });

  it.each(['MISS', 'EXPIRED'] as const)(
    'proves one same-colo HIT -> %s -> HIT cache generation transition',
    async (invalidationStatus) => {
      const fetchImplementation = sequenceFetch([
        cacheResponse('MISS', 'a1-SJC'),
        cacheResponse('HIT', 'a2-SJC'),
        cacheResponse('HIT', 'a3-SJC'),
        cacheResponse(invalidationStatus, 'a4-SJC'),
        cacheResponse('HIT', 'a5-SJC'),
      ]);
      const publish = vi.fn(async () => undefined);

      const result = await runWorkshopConsumerRevalidationSmoke({
        publicSiteOrigin: PUBLIC_ORIGIN,
        publish,
        fetchImplementation,
        wait: async () => undefined,
      });

      expect(result).toEqual({
        url: PUBLIC_URL,
        colo: 'SJC',
        baseline: { cacheStatus: 'HIT', ray: 'a2-SJC' },
        invalidation: {
          cacheStatus: invalidationStatus,
          ray: 'a4-SJC',
        },
        refill: { cacheStatus: 'HIT', ray: 'a5-SJC' },
      });
      expect(publish).toHaveBeenCalledOnce();
      expect(fetchImplementation).toHaveBeenCalledWith(
        new URL(PUBLIC_URL),
        expect.objectContaining({
          method: 'GET',
          redirect: 'manual',
        }),
      );
      const headers = new Headers(fetchImplementation.mock.calls[0]?.[1]?.headers);
      expect(headers.get('accept')).toBe('text/html');
      expect(headers.get('accept-language')).toBe('en');
    },
  );

  it('ignores a cold response from another Cloudflare data center', async () => {
    const fetchImplementation = sequenceFetch([
      cacheResponse('HIT', 'b1-SJC'),
      cacheResponse('MISS', 'b2-LAX'),
      cacheResponse('HIT', 'b3-SJC'),
      cacheResponse('MISS', 'b4-SJC'),
      cacheResponse('HIT', 'b5-SJC'),
    ]);

    const result = await runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish: async () => undefined,
      fetchImplementation,
      wait: async () => undefined,
    });

    expect(result.colo).toBe('SJC');
    expect(result.invalidation.ray).toBe('b4-SJC');
  });

  it('does not treat an accepted Queue message as revalidation success', async () => {
    const fetchImplementation = vi.fn<typeof fetch>(async () => (
      cacheResponse('HIT', 'c1-SJC')
    ));
    const publish = vi.fn(async () => undefined);

    await expect(runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish,
      fetchImplementation,
      wait: async () => undefined,
    })).rejects.toThrow('did not observe cache invalidation');
    expect(publish).toHaveBeenCalledOnce();
  });

  it('requires the invalidated response to be cached again', async () => {
    const fetchImplementation = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(cacheResponse('HIT', 'd1-SJC'))
      .mockImplementation(async () => cacheResponse('MISS', 'd2-SJC'));

    await expect(runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish: async () => undefined,
      fetchImplementation,
      wait: async () => undefined,
    })).rejects.toThrow('did not observe a refilled cache HIT');
  });

  it.each([
    ['redirect', cacheResponse('NONE', 'e1-SJC', { status: 302 })],
    ['wrong zone', cacheResponse('HIT', 'e2-SJC', { zone: 'wiki' })],
    ['non-HTML response', cacheResponse('HIT', 'e3-SJC', {
      contentType: 'application/json',
    })],
    ['uncacheable response', cacheResponse('BYPASS', 'e4-SJC')],
  ])('fails closed on a %s before publishing', async (_label, response) => {
    const publish = vi.fn(async () => undefined);

    await expect(runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish,
      fetchImplementation: sequenceFetch([response]),
      wait: async () => undefined,
    })).rejects.toThrow('Workshop consumer revalidation smoke');
    expect(publish).not.toHaveBeenCalled();
  });
});
