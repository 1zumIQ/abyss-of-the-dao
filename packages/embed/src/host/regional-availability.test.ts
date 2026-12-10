// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';

import {
  invalidateRegionalAvailability, isRegionalDenialConfirmed, probeRegionalAvailability, readCachedRegionalAvailability,
  recordRegionalAvailability, DEFAULT_REGIONAL_PROBE_TIMEOUT_MS,
} from './regional-availability';

const prod = 'https://daoyuan.mayuworld.com';
const preview = 'https://preview.daoyuan.mayuworld.com';
const local = 'http://localhost:3000';
const marker = 'https://cdn.daoyuan.mayuworld.com/policy/region-availability.json';
const header = 'X-Daoyuan-Region-Availability';
function frame() {
  const iframe = document.createElement('iframe');
  document.body.append(iframe);
  return iframe.contentWindow!;
}

describe('host regional availability', () => {
  beforeEach(() => { document.body.innerHTML = '<div id="chat"></div>'; });
  afterEach(() => {
    invalidateRegionalAvailability(window);
    document.body.replaceChildren();
  });

  it('keeps availability on the page when a Tavern Helper runner writes through a parent proxy', () => {
    document.body.replaceChildren();
    const page = frame();
    page.document.body.innerHTML = '<div id="chat"></div>';
    const writes = vi.fn(() => true);
    const parent = new Proxy(page, { set: writes });
    const runner = { parent } as Window;

    recordRegionalAvailability(runner, prod, 'restricted');
    expect(readCachedRegionalAvailability(page, prod)?.state).toBe('restricted');
    expect(writes).not.toHaveBeenCalled();
  });

  it('shares a single credentialless request between Tavern frames until expiry, isolating app origins', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { headers: { [header]: ' Restricted ' } }));
    const now = () => 1_000;
    const first = frame();
    const second = frame();
    await expect(Promise.all([
      probeRegionalAvailability(first, prod, { fetchImpl, now }),
      probeRegionalAvailability(second, prod + '/', { fetchImpl, now, forceRefresh: true }),
    ])).resolves.toEqual(['restricted', 'restricted']);
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(marker, {
      method: 'GET', mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: expect.anything(),
    });
    expect(readCachedRegionalAvailability(second, prod, 60_999)).toMatchObject({ state: 'restricted', source: 'probe', updatedAt: 1_000 });
    expect(readCachedRegionalAvailability(second, preview, 1_000)).toBeNull();
    expect(readCachedRegionalAvailability(second, prod, 61_000)).toBeNull();
  });

  it('ignores an already-aborted caller before starting or joining a probe', async () => {
    const caller = new AbortController();
    caller.abort();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { headers: { [header]: 'available' } }));
    const options = { fetchImpl, signal: caller.signal };
    await expect(probeRegionalAvailability(window, prod, options)).resolves.toBe('unknown');
    expect(fetchImpl).not.toHaveBeenCalled();

    const active = probeRegionalAvailability(window, prod, { fetchImpl });
    await expect(probeRegionalAvailability(window, prod, options)).resolves.toBe('unknown');
    await expect(active).resolves.toBe('available');
  });

  it('lets one caller cancel while a caller without a signal still receives the shared response', async () => {
    let respond!: (response: Response) => void;
    const fetchImpl = vi.fn<typeof fetch>(() => new Promise<Response>((resolve) => { respond = resolve; }));
    const caller = new AbortController();
    const leaving = probeRegionalAvailability(window, prod, { fetchImpl, signal: caller.signal });
    const staying = probeRegionalAvailability(window, prod, { fetchImpl });

    caller.abort();
    await expect(leaving).resolves.toBe('unknown');
    expect(fetchImpl.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
    respond(new Response(null, { headers: { [header]: 'restricted' } }));
    await expect(staying).resolves.toBe('restricted');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('aborts the request when the last caller cancels and accepts an immediate retry', async () => {
    const first = new AbortController();
    const second = new AbortController();
    const fetchImpl = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}));
    const firstProbe = probeRegionalAvailability(window, prod, { fetchImpl, signal: first.signal });
    const secondProbe = probeRegionalAvailability(window, prod, { fetchImpl, signal: second.signal });
    const requestSignal = fetchImpl.mock.calls[0]?.[1]?.signal;

    first.abort();
    expect(requestSignal?.aborted).toBe(false);
    second.abort();
    expect(requestSignal?.aborted).toBe(true);
    let respond!: (response: Response) => void;
    const response = new Promise<Response>((resolve) => { respond = resolve; });
    const retry = probeRegionalAvailability(window, prod, { fetchImpl: () => response });
    await expect(Promise.all([firstProbe, secondProbe])).resolves.toEqual(['unknown', 'unknown']);
    expect(readCachedRegionalAvailability(window, prod)).toBeNull();
    respond(new Response(null, { headers: { [header]: 'available' } }));
    await expect(retry).resolves.toBe('available');
  });

  it('detaches the caller abort listener when the probe settles', async () => {
    const { signal } = new AbortController();
    const added = vi.spyOn(signal, 'addEventListener');
    const removed = vi.spyOn(signal, 'removeEventListener');
    const fetchImpl = async () => new Response(null, { headers: { [header]: 'available' } });
    await probeRegionalAvailability(window, prod, { fetchImpl, signal });
    expect(removed).toHaveBeenCalledWith('abort', added.mock.calls[0]?.[1]);
  });

  it.each([[200, undefined], [200, 'maybe'], [403, 'restricted'], [302, 'available'], [500, 'available']] as const)(
    'gives a short unknown result for HTTP %i with header %s', async (status, value) => {
      const fetchImpl = async () => new Response(null, { status, headers: value ? { [header]: value } : {} });
      await expect(probeRegionalAvailability(window, prod, { fetchImpl, now: () => 100 })).resolves.toBe('unknown');
      expect(readCachedRegionalAvailability(window, prod, 15_100)).toBeNull();
    },
  );

  it('treats an unreadable CORS response as unknown', async () => {
    const fetchImpl = async () => { throw new TypeError('Failed to fetch'); };
    await expect(probeRegionalAvailability(window, prod, { fetchImpl })).resolves.toBe('unknown');
  });

  it('invalidates the owner cache on a connection change', () => {
    const isolated = document.createElement('iframe');
    document.body.replaceChildren(isolated);
    const owner = isolated.contentWindow!;
    const connection = new EventTarget();
    Object.defineProperty(owner.navigator, 'connection', { value: connection });
    recordRegionalAvailability(owner, prod, 'restricted');
    connection.dispatchEvent(new Event('change'));
    expect(readCachedRegionalAvailability(owner, prod)).toBeNull();
  });

  it('aborts a blackholed fetch at the deadline and recovers on a forced refresh', async () => {
    const timers = createVirtualTimers();
    let signal: AbortSignal | null = null;
    const pending = probeRegionalAvailability(window, prod, {
      timers: timers.port,
      fetchImpl: (_url, init) => { signal = init!.signal!; return new Promise(() => {}); },
    });
    timers.advance(DEFAULT_REGIONAL_PROBE_TIMEOUT_MS - 1);
    expect(signal).toHaveProperty('aborted', false);
    timers.advance(1);
    await expect(pending).resolves.toBe('unknown');
    expect(signal).toHaveProperty('aborted', true);
    await expect(probeRegionalAvailability(window, prod, {
      forceRefresh: true, fetchImpl: async () => new Response(null, { headers: { [header]: 'AVAILABLE' } }),
    })).resolves.toBe('available');
  });

  it('lets an iframe denial supersede an older pending probe', async () => {
    const fetchImpl = async () => new Response(null, { headers: { [header]: 'available' } });
    const probe = probeRegionalAvailability(window, preview, { fetchImpl });
    recordRegionalAvailability(window, preview, 'restricted');
    await expect(probe).resolves.toBe('restricted');
    expect(readCachedRegionalAvailability(window, preview)?.source).toBe('embed-denial');
  });

  it('honors a local iframe denial until an explicit refresh clears it', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(probeRegionalAvailability(window, local, { fetchImpl })).resolves.toBe('available');
    recordRegionalAvailability(window, local, 'restricted');
    await expect(probeRegionalAvailability(window, local, { fetchImpl })).resolves.toBe('restricted');
    await expect(probeRegionalAvailability(window, local, { fetchImpl, forceRefresh: true })).resolves.toBe('available');
    expect(readCachedRegionalAvailability(window, local)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('keeps a restricted marker advisory until the target origin reports its own denial', async () => {
    const fetchImpl = async () => new Response(null, { headers: { [header]: 'restricted' } });
    await expect(probeRegionalAvailability(window, prod, { fetchImpl })).resolves.toBe('restricted');
    expect(isRegionalDenialConfirmed(window, prod)).toBe(false);
    recordRegionalAvailability(window, prod, 'restricted');
    expect(isRegionalDenialConfirmed(window, prod)).toBe(true);
    expect(isRegionalDenialConfirmed(window, preview)).toBe(false);
  });

  it.each([
    ['a forced marker recheck', async () => {
      const fetchImpl = async () => new Response(null, { headers: { [header]: 'restricted' } });
      await probeRegionalAvailability(window, prod, { fetchImpl, forceRefresh: true });
      return Date.now();
    }],
    ['its expiry', async () => Date.now() + 60_000],
  ])('stops confirming a target denial after %s', async (_label, settle) => {
    recordRegionalAvailability(window, prod, 'restricted');
    expect(isRegionalDenialConfirmed(window, prod, await settle())).toBe(false);
  });

  it('invalidates cached results and discards responses from the previous network', async () => {
    for (const event of ['offline', 'online']) {
      recordRegionalAvailability(window, preview, 'restricted');
      const pending = probeRegionalAvailability(window, prod, { fetchImpl: async () => new Response(null, { headers: { [header]: 'restricted' } }) });
      window.dispatchEvent(new Event(event));
      expect(readCachedRegionalAvailability(window, preview)).toBeNull();
      await expect(pending).resolves.toBe('unknown');
      expect(readCachedRegionalAvailability(window, prod)).toBeNull();
    }
  });
});
