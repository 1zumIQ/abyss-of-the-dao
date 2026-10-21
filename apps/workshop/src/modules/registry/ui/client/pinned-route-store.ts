'use client';

import { useSyncExternalStore } from 'react';

import type {
  WorkshopConsumerRegistryClient,
  WorkshopConsumerRegistryQueryResultV1,
  WorkshopConsumerRegistryQueryV1,
} from '@/modules/registry/client';

const MAX_PINNED_ROUTES = 32;

type ConsumerQueryKind = WorkshopConsumerRegistryQueryV1['kind'];

type PinnedRoute = Readonly<{
  queryKind: ConsumerQueryKind;
  result: WorkshopConsumerRegistryQueryResultV1 | null;
  revision: number;
  routeKey: string;
  status: 'ready' | 'failed' | 'not-found' | 'closed';
}>;

type PinnedRouteSnapshot = Readonly<{
  revision: number;
  routes: readonly PinnedRoute[];
  takeoverEstablished: boolean;
}>;

const EMPTY_SNAPSHOT = Object.freeze({
  revision: 0,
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
  ): PinnedRoute {
    return this.#replaceRoute({
      queryKind,
      result,
      routeKey,
      status: result.kind === 'not-found' ? 'not-found' : 'ready',
    });
  }

  rememberFailure(
    routeKey: string,
    queryKind: ConsumerQueryKind,
  ): PinnedRoute | null {
    if (!this.#snapshot.takeoverEstablished) return null;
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
      return existing;
    }
    return this.#replaceRoute({
      queryKind,
      result: existing?.result ?? null,
      routeKey,
      status: existing === null ? 'closed' : 'failed',
    });
  }

  #replaceRoute(input: Readonly<{
    queryKind: ConsumerQueryKind;
    result: WorkshopConsumerRegistryQueryResultV1 | null;
    routeKey: string;
    status: PinnedRoute['status'];
  }>): PinnedRoute {
    const revision = this.#snapshot.revision + 1;
    const route = Object.freeze({ ...input, revision });
    const routes = this.#snapshot.routes.filter((candidate) => (
      candidate.routeKey !== input.routeKey
      || candidate.queryKind !== input.queryKind
    ));
    routes.push(route);
    if (routes.length > MAX_PINNED_ROUTES) routes.shift();
    this.#snapshot = Object.freeze({
      revision,
      routes: Object.freeze(routes),
      takeoverEstablished: true,
    });
    this.#listeners.forEach((listener) => listener());
    return route;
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
