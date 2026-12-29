'use client';

import { useSyncExternalStore } from 'react';

import type {
  WorkshopConsumerRegistryClient,
  WorkshopConsumerRegistryQueryResultV1,
  WorkshopConsumerRegistryQueryV1,
} from '@daoyuan/registry/client';

const MAX_PINNED_ROUTES = 32;

type ConsumerQueryKind = WorkshopConsumerRegistryQueryV1['kind'];

type PinnedRoute = Readonly<{
  queryKind: ConsumerQueryKind;
  result: WorkshopConsumerRegistryQueryResultV1 | null;
  routeKey: string;
  status: 'ready' | 'failed' | 'not-found' | 'closed';
}>;

type PinnedRouteSnapshot = Readonly<{
  routes: readonly PinnedRoute[];
  takeoverEstablished: boolean;
}>;

const EMPTY_SNAPSHOT = Object.freeze({
  routes: Object.freeze([]),
  takeoverEstablished: false,
}) satisfies PinnedRouteSnapshot;

export function readPinnedRoute(
  snapshot: PinnedRouteSnapshot,
  routeKey: string,
  queryKind: ConsumerQueryKind,
): PinnedRoute | null {
  return snapshot.routes.find((candidate) => (
    candidate.routeKey === routeKey && candidate.queryKind === queryKind
  )) ?? null;
}

class PinnedRouteStore {
  readonly #listeners = new Set<() => void>();
  #snapshot: PinnedRouteSnapshot = (
    EMPTY_SNAPSHOT
  );

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getSnapshot = (): PinnedRouteSnapshot => this.#snapshot;

  readonly getServerSnapshot = (): PinnedRouteSnapshot => (
    EMPTY_SNAPSHOT
  );

  rememberSuccess(
    routeKey: string,
    queryKind: ConsumerQueryKind,
    result: WorkshopConsumerRegistryQueryResultV1,
  ): void {
    this.#replaceRoute({
      queryKind,
      result,
      routeKey,
      status: result.kind === 'not-found' ? 'not-found' : 'ready',
    });
  }

  rememberFailure(
    routeKey: string,
    queryKind: ConsumerQueryKind,
  ): void {
    if (!this.#snapshot.takeoverEstablished) return;
    const existing = readPinnedRoute(
      this.#snapshot,
      routeKey,
      queryKind,
    );
    if (
      existing?.status === 'failed'
      || existing?.status === 'not-found'
      || existing?.status === 'closed'
    ) {
      return;
    }
    this.#replaceRoute({
      queryKind,
      result: existing?.result ?? null,
      routeKey,
      status: existing === null ? 'closed' : 'failed',
    });
  }

  #replaceRoute(route: PinnedRoute): void {
    const routes = this.#snapshot.routes.filter((candidate) => (
      candidate.routeKey !== route.routeKey
      || candidate.queryKind !== route.queryKind
    ));
    routes.push(Object.freeze(route));
    if (routes.length > MAX_PINNED_ROUTES) routes.shift();
    this.#snapshot = Object.freeze({
      routes: Object.freeze(routes),
      takeoverEstablished: true,
    });
    this.#listeners.forEach((listener) => listener());
  }
}

const sessions = new WeakMap<
  WorkshopConsumerRegistryClient,
  PinnedRouteStore
>();

function getPinnedRouteStore(
  client: WorkshopConsumerRegistryClient,
): PinnedRouteStore {
  const existing = sessions.get(client);
  if (existing) return existing;
  const session = new PinnedRouteStore();
  sessions.set(client, session);
  return session;
}

export function usePinnedRouteStore(
  client: WorkshopConsumerRegistryClient,
): Readonly<{
  session: PinnedRouteStore;
  snapshot: PinnedRouteSnapshot;
}> {
  const session = getPinnedRouteStore(client);
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getServerSnapshot,
  );
  return { session, snapshot };
}
