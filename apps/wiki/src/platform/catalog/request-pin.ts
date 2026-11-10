import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';

import type { WikiDatasetPin } from '@daoyuan/data/dataset-reader';

type PinnedResolutions = Map<object, Promise<unknown>>;

// One scope store per process, also when bundler environments duplicate this module.
const scopeKey = Symbol.for('daoyuan.wiki.catalog-request-pin');
const scopes: AsyncLocalStorage<PinnedResolutions> = (
  (globalThis as { [scopeKey]?: AsyncLocalStorage<PinnedResolutions> })[scopeKey] ??= new AsyncLocalStorage()
);

/**
 * Runs one request in its own pin scope: every Dataset read the request
 * starts, including its streamed render, resolves the published catalog
 * once and reads all values against that revision.
 */
export function runWithCatalogRequestPin<T>(handle: () => T): T {
  return scopes.run(new Map(), handle);
}

/**
 * A reader pin memoizing its resolution in the active request scope. Outside
 * a scope it resolves every time. A failed resolution is not kept, so a later
 * read in the same request can retry it.
 */
export function createCatalogRequestPin(): WikiDatasetPin {
  const pinKey = {};
  return <T>(resolve: () => Promise<T>): Promise<T> => {
    const pinned = scopes.getStore();
    if (pinned === undefined) return resolve();
    const existing = pinned.get(pinKey);
    if (existing !== undefined) return existing as Promise<T>;
    const pending = resolve();
    pinned.set(pinKey, pending);
    pending.catch(() => {
      if (pinned.get(pinKey) === pending) pinned.delete(pinKey);
    });
    return pending;
  };
}
