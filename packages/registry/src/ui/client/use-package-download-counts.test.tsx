/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

import {
  packageDownloadCountsCodec,
  PackageDownloadCountsMaxItems,
  registryPackageDownloadCountsApiUrl,
} from '@daoyuan/registry/domain';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { usePackageDownloadCount, usePackageDownloadCounts } from './use-package-download-counts';

const fetch = vi.fn<typeof globalThis.fetch>();
const alpha = 'dlc:daoyuan.alpha';
const beta = 'dlc:daoyuan.beta';
const gamma = 'dlc:daoyuan.gamma';

function registrySession(): WorkshopConsumerRegistryContextValue {
  return {
    status: 'ready',
    failureReason: null,
    registrySnapshotSource: 'current',
    readOnly: false,
    consumerRegistry: { query: vi.fn() },
    releaseContent: { matchesEntries: vi.fn(), open: vi.fn(), query: vi.fn() },
    retry: vi.fn(),
    copyPinnedBytesForPreview: vi.fn(),
  };
}

let registry: WorkshopConsumerRegistryContextValue;
let now: number;

function createWrapper() {
  const cache = new Map();
  const config = {
    provider: () => cache,
    focusThrottleInterval: 0,
  };
  return function Wrapper({ children }: Readonly<{ children: ReactNode }>) {
    return (
      <WorkshopConsumerRegistryContext.Provider value={registry}>
        <SWRConfig value={config}>{children}</SWRConfig>
      </WorkshopConsumerRegistryContext.Provider>
    );
  };
}

function requestedIds(input: Parameters<typeof globalThis.fetch>[0]) {
  return new URL(String(input), 'http://localhost').searchParams.getAll('packageId');
}

function countResponse(ids: readonly string[], count = 4) {
  return Response.json(packageDownloadCountsCodec.encode({
    asOf: new Date(now).toISOString(),
    items: ids.map((packageId) => ({ packageId, downloadCount: count })),
  }));
}

function deferResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => { resolve = done; });
  return { promise, resolve };
}

describe('package download count hooks', () => {
  beforeEach(() => {
    registry = registrySession();
    now = Date.parse('2026-08-23T00:00:00.000Z');
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    fetch.mockReset().mockImplementation(async (input) => countResponse(requestedIds(input)));
    vi.stubGlobal('fetch', fetch);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('retries public 503s twice and honors Retry-After without a private data provider', async () => {
    vi.useFakeTimers();
    fetch.mockImplementation(async () => new Response(null, {
      status: 503, headers: { 'Retry-After': '4' },
    }));
    const view = renderHook(() => usePackageDownloadCounts([alpha]), { wrapper: createWrapper() });

    await act(async () => { await vi.advanceTimersByTimeAsync(3_999); });
    expect(view.result.current.failed).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(fetch).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(4_000); });
    expect(fetch).toHaveBeenCalledTimes(3);
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('leaves a public 404 for an explicit retry', async () => {
    vi.useFakeTimers();
    fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
    const view = renderHook(() => usePackageDownloadCounts([alpha]), { wrapper: createWrapper() });

    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(view.result.current.failed).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
    await act(async () => { view.result.current.retry(); });
    expect(view.result.current.counts?.get(alpha)).toBe(4);
  });

  it('shares overlapping flights and reuses counts when changing selections', async () => {
    const firstResponse = deferResponse();
    fetch.mockReturnValueOnce(firstResponse.promise);
    const wrapper = createWrapper();
    const directory = renderHook(({ ids }) => usePackageDownloadCounts(ids), {
      wrapper, initialProps: { ids: [beta, alpha, alpha] },
    });
    const publisher = renderHook(() => usePackageDownloadCounts([beta, gamma]), { wrapper });
    const detail = renderHook(() => usePackageDownloadCount(beta), { wrapper });

    await waitFor(() => expect(publisher.result.current.counts?.get(gamma)).toBe(4));
    expect(fetch.mock.calls.map(([input]) => requestedIds(input))).toEqual([[alpha, beta], [gamma]]);
    expect(fetch).toHaveBeenCalledWith(
      registryPackageDownloadCountsApiUrl([alpha, beta]),
      expect.objectContaining({ cache: 'default', credentials: 'omit' }),
    );
    firstResponse.resolve(countResponse([alpha, beta], 0));
    await waitFor(() => expect(detail.result.current).toBe(0));
    expect(publisher.result.current.counts?.get(beta)).toBe(0);

    directory.rerender({ ids: [gamma, alpha] });
    await flushPendingUpdates();
    expect(directory.result.current.counts).toEqual(new Map([[alpha, 0], [gamma, 4]]));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('preserves successful batches and retries only failed or omitted IDs', async () => {
    const packageIds = Array.from({ length: PackageDownloadCountsMaxItems * 2 + 1 }, (_, index) =>
      `dlc:daoyuan.item${String(index).padStart(3, '0')}`);
    const omitted = packageIds.at(-1)!;
    const failed = packageIds.slice(PackageDownloadCountsMaxItems, -1);
    fetch
      .mockImplementationOnce(async (input) => countResponse(requestedIds(input)))
      .mockRejectedValueOnce(new TypeError('Network unavailable'))
      .mockResolvedValueOnce(countResponse([]));
    const view = renderHook(() => usePackageDownloadCounts(packageIds), { wrapper: createWrapper() });

    await waitFor(() => expect(view.result.current.failed).toBe(true));
    expect(view.result.current.counts?.size).toBe(PackageDownloadCountsMaxItems);
    expect(view.result.current.counts?.has(omitted)).toBe(false);
    expect(fetch.mock.calls.map(([input]) => requestedIds(input).length)).toEqual([60, 60, 1]);
    await act(async () => { view.result.current.retry(); });
    await waitFor(() => expect(view.result.current.counts?.size).toBe(packageIds.length));
    expect(fetch.mock.calls.slice(3).map(([input]) => requestedIds(input))).toEqual([failed, [omitted]]);
    expect(view.result.current.failed).toBe(false);
  });

  it.each(['focus', 'online'])('revalidates only expired counts on %s and withdraws failed refreshes', async (event) => {
    const view = renderHook(({ ids }) => usePackageDownloadCounts(ids), {
      wrapper: createWrapper(), initialProps: { ids: [alpha] },
    });
    await waitFor(() => expect(view.result.current.counts?.get(alpha)).toBe(4));
    now += 10_000;
    view.rerender({ ids: [alpha, beta] });
    await waitFor(() => expect(view.result.current.counts?.get(beta)).toBe(4));

    await act(async () => { window.dispatchEvent(new Event(event)); });
    await flushPendingUpdates();
    expect(fetch.mock.calls.map(([input]) => requestedIds(input))).toEqual([[alpha], [beta]]);

    now += 6_000;
    fetch.mockRejectedValueOnce(new TypeError('Network unavailable'));
    window.dispatchEvent(new Event(event));
    await waitFor(() => expect(view.result.current.failed).toBe(true));
    expect(fetch.mock.calls.map(([input]) => requestedIds(input))).toEqual([[alpha], [beta], [alpha]]);
    expect(view.result.current.counts).toEqual(new Map([[beta, 4]]));
  });

  it('waits for a verified session and isolates old in-flight results after replacement', async () => {
    const verified = registry;
    registry = { ...verified, status: 'loading', registrySnapshotSource: null };
    const view = renderHook(() => usePackageDownloadCount(alpha), { wrapper: createWrapper() });
    await flushPendingUpdates();
    expect(fetch).not.toHaveBeenCalled();

    const oldResponse = deferResponse();
    fetch.mockReturnValueOnce(oldResponse.promise);
    registry = verified;
    view.rerender();
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());

    registry = registrySession();
    view.rerender();
    await waitFor(() => expect(view.result.current).toBe(4));
    await act(async () => { oldResponse.resolve(countResponse([alpha], 7)); });
    expect(view.result.current).toBe(4);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
