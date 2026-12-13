import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';

import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';

import type { WikiDatasetRequestLoads } from '@daoyuan/data/dataset-reader';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise } from '@daoyuan/effect-kit/run';

/**
 * The request met published bytes it could not use: the failure ID of its
 * report, if any, and the key the reader named, if its error still carried it.
 */
export type CatalogRequestUnavailability = Readonly<{ failureId?: string; key?: string }>;

type CatalogRequestScope = {
  readonly loads: Map<string, Fiber.Fiber<unknown, unknown>>;
  readonly slots: Map<object, unknown>;
  unavailable: CatalogRequestUnavailability | null;
};

// One scope store per process, also when bundler environments duplicate this module.
const scopeKey = Symbol.for('daoyuan.wiki.catalog-request-scope');
const scopes: AsyncLocalStorage<CatalogRequestScope> = (
  (globalThis as { [scopeKey]?: AsyncLocalStorage<CatalogRequestScope> })[scopeKey] ??= new AsyncLocalStorage()
);

/**
 * Runs one request in its own scope: every Dataset read the request starts,
 * including its streamed render, resolves the published catalog once and
 * reads all values against that revision. The Workers runtime ties I/O to
 * the request that started it, so reads in flight are shared here and never
 * between requests.
 */
export function runWithCatalogRequestScope<T>(handle: () => T): T {
  return scopes.run({ loads: new Map(), slots: new Map(), unavailable: null }, handle);
}

/**
 * Reader loads shared inside the active request scope. Outside a scope every
 * call loads. A failed load is not kept, so a later read in the same request
 * can retry it.
 */
export const catalogRequestLoads: WikiDatasetRequestLoads = <T>(
  key: string,
  load: () => Promise<T>,
): Promise<T> => {
  const loads = scopes.getStore()?.loads;
  if (loads === undefined) return load();
  const existing = loads.get(key) as Fiber.Fiber<T, unknown> | undefined;
  if (existing !== undefined) return runPromise(Fiber.join(existing));
  // Every caller joins the load and receives its failure.
  const loading = fork(portStep(load), { onFailure: () => undefined });
  loads.set(key, loading);
  loading.addObserver((exit) => {
    if (Exit.isFailure(exit) && loads.get(key) === loading) loads.delete(key);
  });
  return runPromise(Fiber.join(loading));
};

/**
 * State one owner keeps for the active request, created on first use; null
 * outside a request scope.
 */
export function catalogRequestSlot<T>(owner: object, create: () => T): T | null {
  const slots = scopes.getStore()?.slots;
  if (slots === undefined) return null;
  if (!slots.has(owner)) slots.set(owner, create());
  return slots.get(owner) as T;
}

/**
 * Records that the active request met published bytes it could not use, so
 * the Worker entry answers its failed response as retryable. The first
 * record is kept. Outside a scope nothing is recorded.
 */
export function markCatalogRequestUnavailable(unavailability: CatalogRequestUnavailability = {}): void {
  const scope = scopes.getStore();
  if (scope === undefined || scope.unavailable !== null) return;
  scope.unavailable = unavailability;
}

/** Whether, and with which failure, the active request met published bytes it could not use. */
export function catalogRequestUnavailability(): CatalogRequestUnavailability | null {
  return scopes.getStore()?.unavailable ?? null;
}
