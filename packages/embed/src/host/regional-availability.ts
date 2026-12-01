import { findAccessibleParentWindow, isTavernChatWindow } from './parent-window';

export const REGIONAL_AVAILABILITY_PATH = '/policy/region-availability.json';
export const REGIONAL_AVAILABILITY_HEADER = 'x-daoyuan-region-availability';
export const DEFAULT_REGIONAL_AVAILABILITY_CDN_ORIGIN = 'https://cdn.daoyuan.mayuworld.com';
export const DEFAULT_REGIONAL_PROBE_TIMEOUT_MS = 800;

export type RegionalAvailabilityState = 'available' | 'restricted' | 'unknown';
export type RegionalAvailabilitySnapshot = Readonly<{
  state: RegionalAvailabilityState;
  updatedAt: number;
  expiresAt: number;
  source: 'probe' | 'embed-denial';
}>;

type MarkerOptions = { cdnOrigin?: string; markerUrl?: string; scriptOrigin?: string };
type ProbeOptions = MarkerOptions & {
  signal?: AbortSignal;
  timeoutMs?: number;
  forceRefresh?: boolean;
  fetchImpl?: typeof fetch;
  now?: () => number;
};

function httpUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

export function resolveRegionalAvailabilityMarkerUrl(appOrigin: string, options: MarkerOptions = {}): string | null {
  if (options.markerUrl !== undefined) return httpUrl(options.markerUrl)?.href ?? null;
  let origin = options.cdnOrigin;
  if (origin === undefined) {
    const target = httpUrl(appOrigin)?.origin;
    if (target !== 'https://daoyuan.mayuworld.com' && target !== 'https://preview.daoyuan.mayuworld.com') return null;
    origin = (options.scriptOrigin && httpUrl(options.scriptOrigin)?.origin) || DEFAULT_REGIONAL_AVAILABILITY_CDN_ORIGIN;
  }
  const cdn = httpUrl(origin);
  return cdn ? new URL(REGIONAL_AVAILABILITY_PATH, cdn.origin).href : null;
}

const storeKey = Symbol.for('@daoyuan/embed/regional-availability');
type Probe = { controller: AbortController; result: Promise<RegionalAvailabilityState>; leases: number };
type Store = {
  cached: Map<string, RegionalAvailabilitySnapshot>;
  pending: Map<string, Probe>;
};
type OwnerWindow = Window & { [storeKey]?: Store };

function ownerOf(sourceWindow: Window): OwnerWindow {
  return findAccessibleParentWindow(sourceWindow, isTavernChatWindow) ?? sourceWindow;
}

function storeFor(owner: OwnerWindow): Store {
  if (owner[storeKey]) return owner[storeKey];
  const store: Store = { cached: new Map(), pending: new Map() };
  owner[storeKey] = store;
  const reset = () => invalidate(store);
  owner.addEventListener('online', reset);
  owner.addEventListener('offline', reset);
  const navigator = owner.navigator as Navigator & { connection?: EventTarget };
  navigator.connection?.addEventListener?.('change', reset);
  return store;
}

function cached(store: Store, key: string, now: number): RegionalAvailabilitySnapshot | null {
  const entry = store.cached.get(key);
  if (entry && entry.expiresAt > now) return entry;
  store.cached.delete(key);
  return null;
}

export function readCachedRegionalAvailability(sourceWindow: Window, appOrigin: string, now = Date.now()): RegionalAvailabilitySnapshot | null {
  return cached(storeFor(ownerOf(sourceWindow)), httpUrl(appOrigin)?.origin ?? appOrigin, now);
}

function snapshot(state: RegionalAvailabilityState, source: RegionalAvailabilitySnapshot['source'], now: number): RegionalAvailabilitySnapshot {
  return { state, updatedAt: now, expiresAt: now + (state === 'unknown' ? 15_000 : 60_000), source };
}

export function recordRegionalAvailability(
  sourceWindow: Window, appOrigin: string, state: 'available' | 'restricted',
  options: { now?: () => number } = {},
): RegionalAvailabilitySnapshot {
  const store = storeFor(ownerOf(sourceWindow));
  const key = httpUrl(appOrigin)?.origin ?? appOrigin;
  const source = state === 'restricted' ? 'embed-denial' : 'probe';
  const entry = snapshot(state, source, (options.now ?? Date.now)());
  invalidate(store, key);
  store.cached.set(key, entry);
  return entry;
}

function invalidate(store: Store, key?: string): void {
  if (key === undefined) {
    for (const probe of store.pending.values()) probe.controller.abort();
    store.pending.clear();
    store.cached.clear();
  } else {
    store.pending.get(key)?.controller.abort();
    store.pending.delete(key);
    store.cached.delete(key);
  }
}

export function invalidateRegionalAvailability(sourceWindow: Window, appOrigin?: string): void {
  invalidate(storeFor(ownerOf(sourceWindow)), appOrigin === undefined ? undefined : httpUrl(appOrigin)?.origin ?? appOrigin);
}

function leaseProbe(store: Store, key: string, probe: Probe, signal?: AbortSignal): Promise<RegionalAvailabilityState> {
  probe.leases += 1;
  if (!signal) return probe.result;

  let onAbort: () => void;
  const cancelled = new Promise<'unknown'>((resolve) => {
    onAbort = () => {
      probe.leases -= 1;
      if (probe.leases === 0 && store.pending.get(key) === probe) {
        store.pending.delete(key);
        probe.controller.abort();
      }
      resolve('unknown');
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
  return Promise.race([probe.result, cancelled]).finally(() => signal.removeEventListener('abort', onAbort));
}

async function fetchMarker(
  owner: Window, url: string, options: ProbeOptions, controller: AbortController,
): Promise<RegionalAvailabilityState> {
  const timer = owner.setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_REGIONAL_PROBE_TIMEOUT_MS);
  try {
    const aborted = new Promise<'unknown'>((resolve) => {
      controller.signal.addEventListener('abort', () => resolve('unknown'), { once: true });
    });
    const fetchImpl = options.fetchImpl ?? owner.fetch.bind(owner);
    const request = fetchImpl(url, {
      method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
    });
    const response = await Promise.race([aborted, request]);
    if (response === 'unknown' || !response.ok || response.redirected) return 'unknown';
    const value = response.headers.get(REGIONAL_AVAILABILITY_HEADER)?.trim().toLowerCase();
    return value === 'available' || value === 'restricted' ? value : 'unknown';
  } catch {
    return 'unknown';
  } finally {
    owner.clearTimeout(timer);
  }
}

export function probeRegionalAvailability(sourceWindow: Window, appOrigin: string, options: ProbeOptions = {}): Promise<RegionalAvailabilityState> {
  if (options.signal?.aborted) return Promise.resolve('unknown');
  const owner = ownerOf(sourceWindow);
  const store = storeFor(owner);
  const key = httpUrl(appOrigin)?.origin ?? appOrigin;
  const now = options.now ?? Date.now;
  const entry = cached(store, key, now());
  const url = resolveRegionalAvailabilityMarkerUrl(key, options);
  if (url === null) {
    if (entry?.source === 'embed-denial') {
      if (options.forceRefresh) store.cached.delete(key);
      else if (entry.state === 'restricted') return Promise.resolve('restricted');
    }
    return Promise.resolve(options.markerUrl !== undefined || options.cdnOrigin !== undefined ? 'unknown' : 'available');
  }
  const pending = store.pending.get(key);
  if (pending) return leaseProbe(store, key, pending, options.signal);
  if (entry && !options.forceRefresh) return Promise.resolve(entry.state);
  const controller = new AbortController();
  const result = fetchMarker(owner, url, options, controller).then((state) => {
    // Only the current probe may update the cache.
    if (store.pending.get(key)?.controller !== controller) return cached(store, key, now())?.state ?? 'unknown';
    store.cached.set(key, snapshot(state, 'probe', now()));
    store.pending.delete(key);
    return state;
  });
  const probe = { controller, result, leases: 0 };
  store.pending.set(key, probe);
  return leaseProbe(store, key, probe, options.signal);
}
