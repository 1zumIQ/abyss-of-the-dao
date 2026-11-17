import { describe, expect, it, vi } from 'vitest';

import {
  runWorkshopConsumerRevalidationSmoke,
  workshopRevalidationSmokeCommand,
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

const PACKAGE_PATH = '/workshop/packages/mod:pub_v1_0123456789abcdef0123456789abcdef.example';
const CONTROL_PATH = '/workshop/publishers/pub_v1_fedcba9876543210fedcba9876543210';
const REQUEST_ID = '018f2000-0000-7000-8000-000000000001';

/** Serves each page and representation its own status sequence; the last status repeats. */
function pageFetch(statuses: Readonly<Record<string, readonly string[]>>, colo = 'SJC') {
  const indices = new Map<string, number>();
  return vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    const representation = url.searchParams.has('_rsc') ? 'rsc' : 'html';
    const key = `${url.pathname} ${representation}`;
    const sequence = statuses[key];
    if (!sequence) throw new Error(`Unexpected public probe ${key}`);
    const index = indices.get(key) ?? 0;
    indices.set(key, index + 1);
    const status = sequence[Math.min(index, sequence.length - 1)]!;
    // Hex Ray IDs: c… for the control page, a… for the invalidated page; b/e mark RSC/HTML.
    const ray = `${url.pathname === CONTROL_PATH ? 'c' : 'a'}${representation === 'rsc' ? 'b' : 'e'}${index}-${colo}`;
    return representation === 'html' ? cacheResponse(status, ray) : rscResponse(status, ray);
  });
}

function scopedRun(fetchImplementation: typeof fetch, publish = vi.fn(async () => undefined)) {
  return runWorkshopConsumerRevalidationSmoke({
    publicSiteOrigin: PUBLIC_ORIGIN,
    publish,
    pathname: PACKAGE_PATH,
    controlPathname: CONTROL_PATH,
    fetchImplementation,
    wait: async () => undefined,
  });
}

function successfulFetch() {
  return representationFetch({
    html: ['HIT', 'MISS', 'HIT'].map((status, index) => cacheResponse(status, `a${index}-NRT`)),
    rsc: ['HIT', 'EXPIRED', 'HIT'].map((status, index) => rscResponse(status, `b${index}-NRT`)),
  });
}

// Smoke failures are plain errors whose message is the operator's report (no code
// field), so these tests pin the phrase that names the failed check.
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
        baseline: { cacheStatus: 'HIT', ray: 'b1-SJC' },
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

  it('keeps each representation on its own baseline colo and ignores cold responses elsewhere', async () => {
    const result = await runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish: async () => undefined,
      fetchImplementation: representationFetch({
        html: [
          cacheResponse('HIT', 'a1-SJC'), cacheResponse('MISS', 'a2-LAX'),
          cacheResponse('MISS', 'a3-SJC'), cacheResponse('HIT', 'a4-SJC'),
        ],
        rsc: [
          rscResponse('HIT', 'b1-LAX'), rscResponse('MISS', 'b2-SJC'),
          rscResponse('EXPIRED', 'b3-LAX'), rscResponse('HIT', 'b4-LAX'),
        ],
      }),
      wait: async () => undefined,
    });

    expect(result.html.colo).toBe('SJC');
    expect(result.rsc.colo).toBe('LAX');
    expect(result.html.invalidation.ray).toBe('a3-SJC');
    expect(result.rsc.invalidation.ray).toBe('b3-LAX');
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

  it('does not publish until both representations are warm', async () => {
    const publish = vi.fn(async () => undefined);
    await expect(runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish,
      fetchImplementation: representationFetch({
        html: () => cacheResponse('HIT', 'a1-SJC'),
        rsc: () => rscResponse('MISS', 'b1-SJC'),
      }),
      wait: async () => undefined,
    })).rejects.toThrow('RSC could not establish a cache HIT before Queue publication');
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

  it('proves a scoped refresh invalidates its page while the control page stays cached', async () => {
    const fetchImplementation = pageFetch({
      [`${PACKAGE_PATH} html`]: ['HIT', 'MISS', 'HIT'],
      [`${PACKAGE_PATH} rsc`]: ['HIT', 'HIT', 'EXPIRED', 'HIT'],
      [`${CONTROL_PATH} html`]: ['HIT'],
      [`${CONTROL_PATH} rsc`]: ['HIT'],
    });

    const result = await scopedRun(fetchImplementation);

    expect(result.html).toMatchObject({
      url: `${PUBLIC_ORIGIN}${PACKAGE_PATH}`,
      invalidation: { cacheStatus: 'MISS' },
      refill: { cacheStatus: 'HIT' },
    });
    expect(result.rsc.invalidation.cacheStatus).toBe('EXPIRED');
    expect(result.control).toMatchObject({
      html: { url: `${PUBLIC_ORIGIN}${CONTROL_PATH}`, baseline: { cacheStatus: 'HIT' }, retained: { cacheStatus: 'HIT' } },
      rsc: { url: `${PUBLIC_ORIGIN}${CONTROL_PATH}?_rsc`, retained: { cacheStatus: 'HIT' } },
    });
    // Retained control evidence comes from the last round, after the purge was observed.
    expect(result.control?.html.retained.ray).toBe('ce3-SJC');
    expect(result.control?.rsc.retained.ray).toBe('cb3-SJC');
  });

  it('fails when the control page is invalidated, so a full refresh cannot pass as scoped', async () => {
    await expect(scopedRun(pageFetch({
      [`${PACKAGE_PATH} html`]: ['HIT', 'MISS', 'HIT'],
      [`${PACKAGE_PATH} rsc`]: ['HIT', 'MISS', 'HIT'],
      [`${CONTROL_PATH} html`]: ['HIT', 'HIT', 'MISS', 'HIT'],
      [`${CONTROL_PATH} rsc`]: ['HIT'],
    }))).rejects.toThrow('Control HTML was invalidated; the refresh was not scoped');
  });

  it('requires same-colo control evidence after the invalidation', async () => {
    const watched = pageFetch({
      [`${PACKAGE_PATH} html`]: ['HIT', 'MISS', 'HIT'],
      [`${PACKAGE_PATH} rsc`]: ['HIT', 'MISS', 'HIT'],
    });
    let controlProbes = 0;
    const fetchImplementation = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname !== CONTROL_PATH) return watched(input, init);
      const isRsc = url.searchParams.has('_rsc');
      // Only the warm probes reach the baseline colo; later rounds land elsewhere.
      const colo = controlProbes++ < 2 ? 'SJC' : 'LAX';
      return isRsc ? rscResponse('HIT', `c${controlProbes}-${colo}`) : cacheResponse('HIT', `c${controlProbes}-${colo}`);
    });

    await expect(scopedRun(fetchImplementation)).rejects.toThrow(
      'Control HTML had no same-colo cache HIT after the invalidation; Control RSC had no same-colo cache HIT after the invalidation',
    );
  });

  it.each([
    ['https://other.example/workshop/packages/x', CONTROL_PATH],
    ['/wiki', CONTROL_PATH],
    [PACKAGE_PATH, PACKAGE_PATH],
  ])('rejects page %s with control %s before probing or publishing', async (pathname, controlPathname) => {
    const fetchImplementation = vi.fn<typeof fetch>();
    const publish = vi.fn(async () => undefined);
    await expect(runWorkshopConsumerRevalidationSmoke({
      publicSiteOrigin: PUBLIC_ORIGIN,
      publish,
      pathname,
      controlPathname,
      fetchImplementation,
      wait: async () => undefined,
    })).rejects.toThrow('Workshop consumer revalidation smoke');
    expect(fetchImplementation).not.toHaveBeenCalled();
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

describe('Workshop consumer revalidation smoke command', () => {
  it('keeps the forced full reconciliation as the default trigger', () => {
    expect(workshopRevalidationSmokeCommand({ target: 'preview' })).toEqual({
      target: 'preview',
      message: { kind: 'card_manifest_reconciliation' },
    });
  });

  it('wakes the consumer for one committed request in scoped mode', () => {
    expect(workshopRevalidationSmokeCommand({
      target: 'production', request: REQUEST_ID, page: PACKAGE_PATH, control: CONTROL_PATH,
    })).toEqual({
      target: 'production',
      message: { kind: 'request_committed', requestId: REQUEST_ID },
      pathname: PACKAGE_PATH,
      controlPathname: CONTROL_PATH,
    });
  });

  it.each([
    [{ target: undefined }],
    [{ target: 'staging' }],
    [{ target: 'preview', request: REQUEST_ID, page: PACKAGE_PATH }],
    [{ target: 'preview', page: PACKAGE_PATH, control: CONTROL_PATH }],
    [{ target: 'preview', request: 'not-a-uuid', page: PACKAGE_PATH, control: CONTROL_PATH }],
  ])('rejects incomplete or invalid input %j', (options) => {
    // The usage line is the CLI's operator-facing contract.
    expect(() => workshopRevalidationSmokeCommand(options)).toThrow('requires --target');
  });
});
