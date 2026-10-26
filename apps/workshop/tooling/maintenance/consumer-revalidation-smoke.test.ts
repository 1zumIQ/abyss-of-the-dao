import { describe, expect, it, vi } from 'vitest';

import {
  runWorkshopConsumerRevalidationSmoke,
} from './consumer-revalidation-smoke';

const PUBLIC_ORIGIN = 'https://preview.example';
const PUBLIC_URL = `${PUBLIC_ORIGIN}/workshop`;
type Representation = 'html' | 'rsc';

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
      'X-Vinext-Cache': overrides.responseStoreStatus ?? cacheStatus,
    },
  });
}

function rscResponse(cacheStatus: string, ray: string): Response {
  return cacheResponse(cacheStatus, ray, { contentType: 'text/x-component' });
}

function representationFetch(responses: Readonly<Record<
  Representation,
  readonly Response[] | (() => Response)
>>) {
  const indices = { html: 0, rsc: 0 };
  return vi.fn<typeof fetch>(async (input) => {
    const representation = new URL(String(input)).searchParams.has('_rsc') ? 'rsc' : 'html';
    const sequence = responses[representation];
    const response = typeof sequence === 'function' ? sequence() : sequence[indices[representation]++];
    if (!response) throw new Error(`Unexpected ${representation} public probe`);
    return response;
  });
}

function successfulFetch() {
  return representationFetch({
    html: ['HIT', 'MISS', 'HIT'].map((status, index) => cacheResponse(status, `a${index}-NRT`)),
    rsc: ['HIT', 'EXPIRED', 'HIT'].map((status, index) => rscResponse(status, `b${index}-NRT`)),
  });
}

describe('Workshop consumer revalidation smoke', () => {
  it('warms both representations before one Queue publication and proves both transitions', async () => {
    const warmed = new Set<Representation>();
    let published = false;
    const probeCounts = { html: 0, rsc: 0 };
    const fetchImplementation = vi.fn<typeof fetch>(async (input) => {
      const representation = new URL(String(input)).searchParams.has('_rsc') ? 'rsc' : 'html';
      probeCounts[representation] += 1;
      const status = !published
        ? (representation === 'html' && probeCounts.html === 1 ? 'MISS' : 'HIT')
        : (probeCounts[representation] === 3 ? (representation === 'html' ? 'MISS' : 'EXPIRED') : 'HIT');
      if (status === 'HIT' && !published) warmed.add(representation);
      return representation === 'html'
        ? cacheResponse(status, `a${probeCounts.html}-SJC`)
        : rscResponse(status, `b${probeCounts.rsc}-SJC`);
    });
    const publish = vi.fn(async () => {
      expect([...warmed].sort()).toEqual(['html', 'rsc']);
      published = true;
    });

    const result = await runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish,
      fetchImplementation,
      wait: async () => undefined,
    });

    expect(publish).toHaveBeenCalledOnce();
    expect(result).toEqual({
      html: {
        url: PUBLIC_URL,
        colo: 'SJC',
        baseline: { cacheStatus: 'HIT', ray: 'a2-SJC' },
        invalidation: { cacheStatus: 'MISS', ray: 'a3-SJC' },
        refill: { cacheStatus: 'HIT', ray: 'a4-SJC' },
      },
      rsc: {
        url: `${PUBLIC_URL}?_rsc`,
        colo: 'SJC',
        baseline: { cacheStatus: 'HIT', ray: 'b2-SJC' },
        invalidation: { cacheStatus: 'EXPIRED', ray: 'b3-SJC' },
        refill: { cacheStatus: 'HIT', ray: 'b4-SJC' },
      },
    });
  });

  it('uses anonymous canonical HTML and full-navigation RSC request identities', async () => {
    const fetchImplementation = successfulFetch();
    await runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish: async () => undefined,
      fetchImplementation,
      wait: async () => undefined,
    });

    for (const [url, init] of fetchImplementation.mock.calls) {
      const headers = new Headers(init?.headers);
      const isRsc = new URL(String(url)).searchParams.has('_rsc');
      expect(init?.method).toBe('GET');
      expect(init?.redirect).toBe('manual');
      expect(headers.get('accept')).toBe(isRsc ? 'text/x-component' : 'text/html');
      expect(headers.get('rsc')).toBe(isRsc ? '1' : null);
      expect(headers.get('accept-language')).toBe('en');
      expect(headers.has('cookie')).toBe(false);
      expect(headers.has('next-router-state-tree')).toBe(false);
    }
  });

  it('observes Response Store while the outer Worker remains uncached', async () => {
    const result = await runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish: async () => undefined,
      fetchImplementation: representationFetch({
        html: ['HIT', 'MISS', 'HIT'].map((status, index) => cacheResponse('DYNAMIC', `a${index}-NRT`, {
          responseStoreStatus: status,
        })),
        rsc: ['HIT', 'EXPIRED', 'HIT'].map((status, index) => cacheResponse('DYNAMIC', `b${index}-NRT`, {
          contentType: 'text/x-component', responseStoreStatus: status,
        })),
      }),
      wait: async () => undefined,
    });

    expect([result.html.baseline.cacheStatus, result.html.invalidation.cacheStatus, result.html.refill.cacheStatus])
      .toEqual(['HIT', 'MISS', 'HIT']);
    expect([result.rsc.baseline.cacheStatus, result.rsc.invalidation.cacheStatus, result.rsc.refill.cacheStatus])
      .toEqual(['HIT', 'EXPIRED', 'HIT']);
  });

  it('rejects outer CDN cache evidence without Response Store status before publishing', async () => {
    const htmlResponse = cacheResponse('HIT', 'a1-SJC');
    htmlResponse.headers.delete('X-Vinext-Cache');
    const publish = vi.fn(async () => undefined);

    await expect(runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish,
      fetchImplementation: representationFetch({
        html: [htmlResponse],
        rsc: [rscResponse('HIT', 'b1-SJC')],
      }),
      wait: async () => undefined,
    })).rejects.toThrow('X-Vinext-Cache is missing or unsupported');
    expect(publish).not.toHaveBeenCalled();
  });

  it('establishes a common baseline colo and ignores later cold responses from another colo', async () => {
    const result = await runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish: async () => undefined,
      fetchImplementation: representationFetch({
        html: [
          cacheResponse('HIT', 'a1-SJC'), cacheResponse('HIT', 'a2-SJC'),
          cacheResponse('MISS', 'a3-LAX'), cacheResponse('HIT', 'a4-SJC'),
          cacheResponse('MISS', 'a5-SJC'), cacheResponse('HIT', 'a6-SJC'),
        ],
        rsc: [
          rscResponse('HIT', 'b1-LAX'), rscResponse('HIT', 'b2-SJC'),
          rscResponse('MISS', 'b3-SJC'), rscResponse('HIT', 'b4-SJC'),
        ],
      }),
      wait: async () => undefined,
    });

    expect(result.html.colo).toBe('SJC');
    expect(result.rsc.colo).toBe('SJC');
    expect(result.html.baseline.ray).toBe('a2-SJC');
    expect(result.html.invalidation.ray).toBe('a5-SJC');
    expect(result.rsc.invalidation.ray).toBe('b3-SJC');
  });

  it.each(['html', 'rsc'] as const)(
    'does not pass when only the other representation was invalidated (%s remains warm)',
    async (unchanged) => {
      const statuses = { html: 0, rsc: 0 };
      const publish = vi.fn(async () => undefined);
      await expect(runWorkshopConsumerRevalidationSmoke({
        publicSiteOrigin: PUBLIC_ORIGIN,
        publish,
        fetchImplementation: vi.fn<typeof fetch>(async (input) => {
          const representation = new URL(String(input)).searchParams.has('_rsc') ? 'rsc' : 'html';
          const status = representation !== unchanged && statuses[representation]++ === 1 ? 'MISS' : 'HIT';
          return representation === 'html' ? cacheResponse(status, 'a1-SJC') : rscResponse(status, 'b1-SJC');
        }),
        wait: async () => undefined,
      })).rejects.toThrow(`${unchanged.toUpperCase()} did not observe cache invalidation`);
      expect(publish).toHaveBeenCalledOnce();
    },
  );

  it('requires each invalidated response to be cached again', async () => {
    let rscProbes = 0;
    await expect(runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish: async () => undefined,
      fetchImplementation: representationFetch({
        html: ['HIT', 'MISS', 'HIT'].map((status, index) => cacheResponse(status, `a${index}-SJC`)),
        rsc: () => rscResponse(rscProbes++ === 0 ? 'HIT' : 'MISS', 'b1-SJC'),
      }),
      wait: async () => undefined,
    })).rejects.toThrow('RSC did not observe a refilled cache HIT');
  });

  it('does not publish when the representations never share a baseline colo', async () => {
    const publish = vi.fn(async () => undefined);
    await expect(runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish,
      fetchImplementation: representationFetch({
        html: () => cacheResponse('HIT', 'a1-SJC'),
        rsc: () => rscResponse('HIT', 'b1-LAX'),
      }),
      wait: async () => undefined,
    })).rejects.toThrow('could not establish HTML and RSC cache HITs in one colo');
    expect(publish).not.toHaveBeenCalled();
  });

  it.each([
    ['redirect', 'html', () => cacheResponse('NONE', 'e1-SJC', { status: 302 })],
    ['wrong zone', 'html', () => cacheResponse('HIT', 'e2-SJC', { zone: 'wiki' })],
    ['non-HTML response', 'html', () => cacheResponse('HIT', 'e3-SJC', { contentType: 'application/json' })],
    ['HTML in place of RSC', 'rsc', () => cacheResponse('HIT', 'e4-SJC')],
    ['uncacheable response', 'rsc', () => cacheResponse('BYPASS', 'e5-SJC', { contentType: 'text/x-component' })],
  ] as const)('fails closed on a %s before publishing', async (_label, representation, response) => {
    const publish = vi.fn(async () => undefined);
    await expect(runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish,
      fetchImplementation: representationFetch({
        html: () => representation === 'html' ? response() : cacheResponse('HIT', 'a1-SJC'),
        rsc: () => representation === 'rsc' ? response() : rscResponse('HIT', 'b1-SJC'),
      }),
      wait: async () => undefined,
    })).rejects.toThrow('Workshop consumer revalidation smoke');
    expect(publish).not.toHaveBeenCalled();
  });

  it('reports a rejected Queue publication after warming both representations', async () => {
    const publish = vi.fn(async () => { throw new Error('Queue unavailable'); });
    await expect(runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish,
      fetchImplementation: successfulFetch(),
      wait: async () => undefined,
    })).rejects.toThrow('could not publish the Queue trigger');
    expect(publish).toHaveBeenCalledOnce();
  });
});
