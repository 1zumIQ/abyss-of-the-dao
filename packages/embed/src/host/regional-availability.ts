import { windowTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';

import { findAccessibleParentWindow, isTavernChatWindow } from './parent-window';

export const REGIONAL_AVAILABILITY_PATH = '/policy/region-availability.json';
export const REGIONAL_AVAILABILITY_HEADER = 'x-daoyuan-region-availability';
export const DEFAULT_REGIONAL_PROBE_TIMEOUT_MS = 800;

export type RegionalAvailabilityState = 'available' | 'restricted' | 'unknown';
export type RegionalAvailabilitySnapshot = Readonly<{
  state: RegionalAvailabilityState;
  updatedAt: number;
  expiresAt: number;
  source: 'probe' | 'embed-denial';
}>;

type ProbeOptions = {
  signal?: AbortSignal;
  forceRefresh?: boolean;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /**
   * Timers for the probe's deadline. Defaults to the timers of the window
   * that owns the shared probe (the Tavern page when one is reachable), so a
   * deadline outlives the frame that started it.
   */
  timers?: TimerPort;
};

function httpUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

// Only the current script target is embedded in a release.
declare const __DAOYUAN_REGIONAL_APP_ORIGIN__: string | undefined;

function markerUrlFor(appOrigin: string): string | null {
  if (appOrigin === 'https://daoyuan.mayuworld.com'
    || (typeof __DAOYUAN_REGIONAL_APP_ORIGIN__ === 'string'
      && __DAOYUAN_REGIONAL_APP_ORIGIN__.startsWith('https://')
      && appOrigin === __DAOYUAN_REGIONAL_APP_ORIGIN__)) {
    return 'https://cdn.daoyuan.mayuworld.com' + REGIONAL_AVAILABILITY_PATH;
  }
  return null;
}

const storeKey = Symbol.for('@daoyuan/embed/regional-availability');
type Probe = { controller: AbortController; result: Promise<RegionalAvailabilityState>; leases: number };
type Store = {
  cached: Map<string, RegionalAvailabilitySnapshot>;
  pending: Map<string, Probe>;
};
type OwnerWindow = Window & { [storeKey]?: Store };

function ownerOf(sourceWindow: Window): OwnerWindow {
  const parent = findAccessibleParentWindow(sourceWindow, isTavernChatWindow);
  return parent?.document?.defaultView ?? parent ?? sourceWindow;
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

/**
 * Whether `appOrigin` itself denied this network. The CDN marker reports the
 * country of the CDN request, whose egress can differ from the main site's, so
 * its `restricted` only lets passive work skip. An explicit attempt still
 * contacts the target and ends regionally only on the target's own denial,
 * recorded here until it expires, a forced recheck or a network change.
 */
export function isRegionalDenialConfirmed(sourceWindow: Window, appOrigin: string, now = Date.now()): boolean {
  const entry = readCachedRegionalAvailability(sourceWindow, appOrigin, now);
  return entry?.state === 'restricted' && entry.source === 'embed-denial';
}

function snapshot(state: RegionalAvailabilityState, source: RegionalAvailabilitySnapshot['source'], now: number): RegionalAvailabilitySnapshot {
  return { state, updatedAt: now, expiresAt: now + (state === 'unknown' ? 15_000 : 60_000), source };
}

export function recordRegionalAvailability(
  sourceWindow: Window, appOrigin: string, state: 'available' | 'restricted', now = Date.now(),
): RegionalAvailabilitySnapshot {
  const store = storeFor(ownerOf(sourceWindow));
  const key = httpUrl(appOrigin)?.origin ?? appOrigin;
  const source = state === 'restricted' ? 'embed-denial' : 'probe';
  const entry = snapshot(state, source, now);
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
  const timers = options.timers ?? windowTimers(owner);
  const timer = timers.setTimeout(() => { controller.abort(); }, DEFAULT_REGIONAL_PROBE_TIMEOUT_MS);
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
    timers.clearTimeout(timer);
  }
}

export function probeRegionalAvailability(sourceWindow: Window, appOrigin: string, options: ProbeOptions = {}): Promise<RegionalAvailabilityState> {
  if (options.signal?.aborted) return Promise.resolve('unknown');
  const owner = ownerOf(sourceWindow);
  const store = storeFor(owner);
  const key = httpUrl(appOrigin)?.origin ?? appOrigin;
  const now = options.now ?? Date.now;
  const entry = cached(store, key, now());
  const url = markerUrlFor(key);
  if (url === null) {
    if (options.forceRefresh) store.cached.delete(key);
    else if (entry?.source === 'embed-denial') return Promise.resolve('restricted');
    return Promise.resolve('available');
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
