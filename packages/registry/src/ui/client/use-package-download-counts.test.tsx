/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import * as Clock from 'effect/Clock';
import type { ReactNode } from 'react';
import { SWRConfig, type Middleware } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

import {
  packageDownloadCountsCodec,
  PackageDownloadCountsMaxItems,
} from '@daoyuan/registry/domain';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { usePackageDownloadCount, usePackageDownloadCounts } from './use-package-download-counts';

const alpha = 'dlc:daoyuan.alpha';
const beta = 'dlc:daoyuan.beta';
const gamma = 'dlc:daoyuan.gamma';

/** A verified consumer session; each call is a new Registry generation with its own client identity. */
function registrySession(): WorkshopConsumerRegistryContextValue {
  return {
    status: 'ready',
    failureReason: null,
    registrySnapshotSource: 'current',
    consumerRegistry: { query: vi.fn(), collection: vi.fn(), packageCover: vi.fn(), packageName: vi.fn() },
    releaseContent: { matchesEntries: vi.fn(), open: vi.fn(), query: vi.fn() },
    retry: vi.fn(),
    copyPinnedBytesForPreview: vi.fn(),
  };
}

let registry: WorkshopConsumerRegistryContextValue;
const clock = installEffectTestClock();

/** The wall clock the hooks measure freshness on. */
const now = () => clock.runner().runSync(Clock.currentTimeMillis);

/**
 * Reads SWR has finished, successful or not. SWR starts focus and reconnect
 * revalidation on its own timer, so a test waits for the read itself to settle.
 */
let settledReads = 0;
const trackReads: Middleware = (useSWRNext) => (key, fetcher, configuration) => {
  const tracked = fetcher === null ? null : (...args: unknown[]) => {
    const read = Promise.resolve(fetcher(...args));
    void read.then(
      () => { settledReads += 1; },
      () => { settledReads += 1; },
    );
    return read;
  };
  return useSWRNext(key, tracked as typeof fetcher, configuration);
};

/** Waits until SWR has settled `count` more reads than `since`. */
async function readsSettled(since: number, count = 1) {
  await waitFor(() => expect(settledReads - since).toBeGreaterThanOrEqual(count));
}

function createWrapper() {
  const cache = new Map();
  const config = {
    provider: () => cache,
    focusThrottleInterval: 0,
    use: [trackReads],
  };
  return function Wrapper({ children }: Readonly<{ children: ReactNode }>) {
    return (
      <clock.Provider>
        <WorkshopConsumerRegistryContext.Provider value={registry}>
          <SWRConfig value={config}>{children}</SWRConfig>
        </WorkshopConsumerRegistryContext.Provider>
      </clock.Provider>
    );
  };
}

function countResponse(ids: readonly string[], count = 4) {
  return Response.json(packageDownloadCountsCodec.encode({
    asOf: new Date(now()).toISOString(),
    items: ids.map((packageId) => ({ packageId, downloadCount: count })),
  }));
}

function deferResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => { resolve = done; });
  return { promise, resolve };
}

type Reply = (packageIds: readonly string[]) => Response | Promise<Response>;

/**
 * The public download-count endpoint. By default every requested package has four downloads; queued replies
 * answer the next requests in order. Each request records the package IDs it asked for and how it was sent.
 */
function countEndpoint() {
  const requests: Array<Readonly<{ packageIds: string[]; init?: RequestInit }>> = [];
  const replies: Reply[] = [];
  let fallback: Reply = countResponse;
  const fetch = async (input: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
    const packageIds = new URL(String(input), 'http://localhost').searchParams.getAll('packageId');
    requests.push({ packageIds, init });
    return (replies.shift() ?? fallback)(packageIds);
  };
  return {
    fetch,
    requests,
    /** The package IDs of every request so far, in order. */
    requested: () => requests.map(({ packageIds }) => packageIds),
    reply(...next: Reply[]) { replies.push(...next); },
    /** Answers every request from now on. */
    always(next: Reply) { fallback = next; },
  };
}

let endpoint: ReturnType<typeof countEndpoint>;
const networkFailure: Reply = () => Promise.reject(new TypeError('Network unavailable'));

describe('package download count hooks', () => {
  beforeEach(() => {
    settledReads = 0;
    registry = registrySession();
    endpoint = countEndpoint();
    vi.stubGlobal('fetch', endpoint.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('public endpoint failures', () => {
    it('carries a failed package’s retry deadline across new search matches', async () => {
      endpoint.reply(() => new Response(null, { status: 503 }));
      const view = renderHook(({ ids }) => usePackageDownloadCounts(ids), {
        wrapper: createWrapper(), initialProps: { ids: [alpha] },
      });
      await waitFor(() => expect(view.result.current.failed).toBe(true));
      await clock.advance(600);
      view.rerender({ ids: [alpha, beta] });
      await waitFor(() => expect(view.result.current.counts?.get(beta)).toBe(4));
      expect(endpoint.requested()).toEqual([[alpha], [beta]]);

      await clock.advance(400);

      await waitFor(() => expect(view.result.current.counts?.get(alpha)).toBe(4));
      expect(endpoint.requested()).toEqual([[alpha], [beta], [alpha]]);
    });

    it('retries a 503 twice, each after its Retry-After delay, then stops', async () => {
      endpoint.always(() => new Response(null, { status: 503, headers: { 'Retry-After': '4' } }));
      const view = renderHook(() => usePackageDownloadCounts([alpha]), { wrapper: createWrapper() });
      // The failed read schedules its retry once its response has been handled.
      const nextRetry = () => act(() => clock.nextWakeUp());

      expect(await nextRetry()).toBe(4_000);
      await clock.advance(3_999);
      expect(view.result.current.failed).toBe(true);
      expect(view.result.current.failure).toMatchObject({ operation: 'get_package_counts', httpStatus: 503 });
      expect(endpoint.requests).toHaveLength(1);
      await clock.advance(1);
      await waitFor(() => expect(endpoint.requests).toHaveLength(2));
      expect(await nextRetry()).toBe(4_000);
      const before = settledReads;
      await clock.advance(4_000);
      await waitFor(() => expect(endpoint.requests).toHaveLength(3));
      await readsSettled(before);
      expect(clock.pendingSleeps()).toBe(0);
      await clock.advance(10_000);
      expect(endpoint.requests).toHaveLength(3);
    });

    it('leaves a 404 for an explicit retry', async () => {
      endpoint.reply(() => new Response(null, { status: 404 }));
      const view = renderHook(() => usePackageDownloadCounts([alpha]), { wrapper: createWrapper() });

      await waitFor(() => expect(view.result.current.failed).toBe(true));
      await readsSettled(0);
      expect(clock.pendingSleeps()).toBe(0);
      await clock.advance(10_000);
      expect(endpoint.requests).toHaveLength(1);
    });

    it('loads the counts on an explicit retry after a 404', async () => {
      endpoint.reply(() => new Response(null, { status: 404 }));
      const view = renderHook(() => usePackageDownloadCounts([alpha]), { wrapper: createWrapper() });
      await waitFor(() => expect(view.result.current.failed).toBe(true));

      await act(async () => { view.result.current.retry(); });

      expect(view.result.current.counts?.get(alpha)).toBe(4);
      expect(view.result.current.failed).toBe(false);
    });
  });

  it('reports a retry in progress until it answers', async () => {
    const answer = deferResponse();
    endpoint.reply(() => new Response(null, { status: 404 }), () => answer.promise);
    const view = renderHook(() => usePackageDownloadCounts([alpha]), { wrapper: createWrapper() });
    await waitFor(() => expect(view.result.current).toMatchObject({ failed: true, retrying: false }));

    await act(async () => { view.result.current.retry(); });
    expect(view.result.current).toMatchObject({ failed: true, retrying: true });
    answer.resolve(countResponse([alpha]));

    await waitFor(() => expect(view.result.current).toMatchObject({ failed: false, retrying: false }));
  });

  describe('shared reads', () => {
    it('reads each package once across overlapping selections, without credentials', async () => {
      const wrapper = createWrapper();
      renderHook(() => usePackageDownloadCounts([beta, alpha, alpha]), { wrapper });
      const publisher = renderHook(() => usePackageDownloadCounts([beta, gamma]), { wrapper });
      renderHook(() => usePackageDownloadCount(beta), { wrapper });

      await waitFor(() => expect(publisher.result.current.counts?.get(beta)).toBe(4));

      expect(endpoint.requested()).toEqual([[alpha, beta], [gamma]]);
      expect(endpoint.requests[0]?.init).toMatchObject({ cache: 'default', credentials: 'omit' });
    });

    it('delivers an in-flight count to every selection waiting on it', async () => {
      const first = deferResponse();
      endpoint.reply(() => first.promise);
      const wrapper = createWrapper();
      renderHook(() => usePackageDownloadCounts([beta, alpha]), { wrapper });
      const publisher = renderHook(() => usePackageDownloadCounts([beta, gamma]), { wrapper });
      const detail = renderHook(() => usePackageDownloadCount(beta), { wrapper });
      await waitFor(() => expect(publisher.result.current.counts?.get(gamma)).toBe(4));

      first.resolve(countResponse([alpha, beta], 0));

      await waitFor(() => expect(detail.result.current).toBe(0));
      expect(publisher.result.current.counts?.get(beta)).toBe(0);
    });

    it('reuses known counts when a selection changes', async () => {
      const wrapper = createWrapper();
      const directory = renderHook(({ ids }) => usePackageDownloadCounts(ids), {
        wrapper, initialProps: { ids: [beta, alpha] },
      });
      const publisher = renderHook(() => usePackageDownloadCounts([gamma]), { wrapper });
      await waitFor(() => expect(publisher.result.current.counts?.get(gamma)).toBe(4));
      await waitFor(() => expect(directory.result.current.counts?.get(alpha)).toBe(4));

      const before = settledReads;
      directory.rerender({ ids: [gamma, alpha] });
      await readsSettled(before);

      expect(directory.result.current.counts).toEqual(new Map([[alpha, 4], [gamma, 4]]));
      expect(endpoint.requests).toHaveLength(2);
    });
  });

  describe('batches', () => {
    const packageIds = Array.from({ length: PackageDownloadCountsMaxItems * 2 + 1 }, (_, index) =>
      `dlc:daoyuan.item${String(index).padStart(3, '0')}`);
    const firstBatch = packageIds.slice(0, PackageDownloadCountsMaxItems);
    const failedBatch = packageIds.slice(PackageDownloadCountsMaxItems, -1);
    const omitted = packageIds.at(-1)!;

    /** Three batches: the first succeeds, the second fails in transit, the third answers without its package. */
    async function renderPartlyFailedBatches() {
      endpoint.reply(countResponse, networkFailure, () => countResponse([]));
      const view = renderHook(() => usePackageDownloadCounts(packageIds), { wrapper: createWrapper() });
      await waitFor(() => expect(view.result.current.failed).toBe(true));
      return view;
    }

    it('splits a large selection into batches of the endpoint maximum', async () => {
      await renderPartlyFailedBatches();

      expect(endpoint.requested()).toEqual([firstBatch, failedBatch, [omitted]]);
    });

    it('keeps the counts of a successful batch when another batch fails', async () => {
      const view = await renderPartlyFailedBatches();

      expect([...view.result.current.counts?.keys() ?? []]).toEqual(firstBatch);
    });

    it('retries only the failed packages', async () => {
      const view = await renderPartlyFailedBatches();

      await act(async () => { view.result.current.retry(); });
      await waitFor(() => expect(view.result.current.failed).toBe(false));

      // The omitted package's answer came from a successful read; asking again cannot change it.
      expect(endpoint.requested().slice(3)).toEqual([failedBatch]);
      expect(view.result.current.counts?.size).toBe(packageIds.length - 1);
    });

    it('keeps a non-retryable batch out of another batch’s automatic retry', async () => {
      endpoint.reply(() => new Response(null, { status: 404 }), () => new Response(null, { status: 503 }));
      const view = renderHook(() => usePackageDownloadCounts([...firstBatch, omitted]), { wrapper: createWrapper() });
      await readsSettled(0);

      await clock.advance(1_000);

      await waitFor(() => expect(view.result.current.counts?.get(omitted)).toBe(4));
      expect(endpoint.requested()).toEqual([firstBatch, [omitted], [omitted]]);
      expect(view.result.current.failure?.httpStatus).toBe(404);
    });
  });

  describe('packages the current Registry no longer lists', () => {
    it('reports a package a successful read leaves out as unlisted, not failed', async () => {
      endpoint.reply(() => countResponse([alpha]));
      const view = renderHook(() => usePackageDownloadCounts([alpha, beta]), { wrapper: createWrapper() });

      await waitFor(() => expect(view.result.current.unlisted).toBe(true));

      expect(view.result.current.failed).toBe(false);
      expect(view.result.current.counts).toEqual(new Map([[alpha, 4]]));
    });
  });

  describe.each(['focus', 'online'])('on %s', (event) => {
    it('resumes a transient failure after the automatic retry budget is exhausted', async () => {
      const busy: Reply = () => new Response(null, { status: 503 });
      endpoint.reply(busy, busy, busy);
      const view = renderHook(() => usePackageDownloadCount(alpha), { wrapper: createWrapper() });
      await readsSettled(0);
      await clock.advance(1_000);
      await readsSettled(1);
      await clock.advance(2_000);
      await readsSettled(2);
      expect(view.result.current).toBeNull();
      expect(endpoint.requests).toHaveLength(3);

      window.dispatchEvent(new Event(event));

      await waitFor(() => expect(view.result.current).toBe(4));
      expect(endpoint.requests).toHaveLength(4);
    });

    /** Alpha is read, then beta 10 seconds later; counts stay fresh for five minutes. */
    async function renderStaggeredCounts() {
      const view = renderHook(({ ids }) => usePackageDownloadCounts(ids), {
        wrapper: createWrapper(), initialProps: { ids: [alpha] },
      });
      await waitFor(() => expect(view.result.current.counts?.get(alpha)).toBe(4));
      await clock.advance(10_000);
      view.rerender({ ids: [alpha, beta] });
      await waitFor(() => expect(view.result.current.counts?.get(beta)).toBe(4));
      return view;
    }

    it('leaves fresh counts alone', async () => {
      await renderStaggeredCounts();
      const before = settledReads;

      await act(async () => { window.dispatchEvent(new Event(event)); });
      await readsSettled(before);

      expect(endpoint.requested()).toEqual([[alpha], [beta]]);
    });

    it('revalidates only the expired counts', async () => {
      await renderStaggeredCounts();
      await clock.advance(291_000);
      const before = settledReads;

      await act(async () => { window.dispatchEvent(new Event(event)); });
      await readsSettled(before);

      expect(endpoint.requested()).toEqual([[alpha], [beta], [alpha]]);
    });

    it('withdraws a count whose refresh fails', async () => {
      const view = await renderStaggeredCounts();
      await clock.advance(291_000);
      endpoint.reply(networkFailure);

      window.dispatchEvent(new Event(event));

      await waitFor(() => expect(view.result.current.failed).toBe(true));
      expect(view.result.current.counts).toEqual(new Map([[beta, 4]]));
    });
  });

  describe('Registry session', () => {
    it('waits for a verified session before reading counts', async () => {
      registry = { ...registry, status: 'loading', registrySnapshotSource: null };
      const view = renderHook(() => usePackageDownloadCount(alpha), { wrapper: createWrapper() });

      // Rendering runs SWR's effects; with no session there is no key, so nothing reads.
      expect(endpoint.requests).toHaveLength(0);
      expect(view.result.current).toBeNull();

      registry = registrySession();
      view.rerender();
      await waitFor(() => expect(view.result.current).toBe(4));
    });

    it('ignores a late count from a session that has been replaced', async () => {
      const old = deferResponse();
      endpoint.reply(() => old.promise);
      const view = renderHook(() => usePackageDownloadCount(alpha), { wrapper: createWrapper() });
      await waitFor(() => expect(endpoint.requests).toHaveLength(1));

      registry = registrySession();
      view.rerender();
      await waitFor(() => expect(view.result.current).toBe(4));
      await act(async () => { old.resolve(countResponse([alpha], 7)); });

      expect(view.result.current).toBe(4);
    });
  });
});
