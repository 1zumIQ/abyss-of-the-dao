'use client';

import { useSyncExternalStore } from 'react';

import type { WorkshopConsumerRegistryClient } from '@/modules/local-preview/ui/session';
import type {
  WorkshopConsumerRegistryQueryResultV1,
  WorkshopConsumerRegistryQueryV1,
} from '@/modules/local-preview/worker';

const MAX_PINNED_CONSUMER_ROUTES = 32;

type ConsumerQueryKind = WorkshopConsumerRegistryQueryV1['kind'];

export type PinnedConsumerRouteResult = Readonly<{
  queryKind: ConsumerQueryKind;
  result: WorkshopConsumerRegistryQueryResultV1 | null;
  revision: number;
  routeKey: string;
  status: 'ready' | 'failed' | 'not-found' | 'closed';
}>;

export type PinnedConsumerRegistrySnapshot = Readonly<{
  revision: number;
  routes: readonly PinnedConsumerRouteResult[];
  takeoverEstablished: boolean;
}>;

const EMPTY_PINNED_CONSUMER_REGISTRY_SNAPSHOT = Object.freeze({
  revision: 0,
  routes: Object.freeze([]),
  takeoverEstablished: false,
}) satisfies PinnedConsumerRegistrySnapshot;

export function readPinnedConsumerRoute(
  snapshot: PinnedConsumerRegistrySnapshot,
  routeKey: string,
  queryKind: ConsumerQueryKind,
): PinnedConsumerRouteResult | null {
  return snapshot.routes.find((candidate) => (
    candidate.routeKey === routeKey && candidate.queryKind === queryKind
  )) ?? null;
}

class PinnedConsumerRegistrySession {
  readonly #listeners = new Set<() => void>();
  #snapshot: PinnedConsumerRegistrySnapshot = (
    EMPTY_PINNED_CONSUMER_REGISTRY_SNAPSHOT
  );

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getSnapshot = (): PinnedConsumerRegistrySnapshot => this.#snapshot;

  readonly getServerSnapshot = (): PinnedConsumerRegistrySnapshot => (
    EMPTY_PINNED_CONSUMER_REGISTRY_SNAPSHOT
  );

  rememberSuccess(
    routeKey: string,
    queryKind: ConsumerQueryKind,
    result: WorkshopConsumerRegistryQueryResultV1,
  ): PinnedConsumerRouteResult {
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
  ): PinnedConsumerRouteResult | null {
    if (!this.#snapshot.takeoverEstablished) return null;
    const existing = readPinnedConsumerRoute(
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
    status: PinnedConsumerRouteResult['status'];
  }>): PinnedConsumerRouteResult {
    const revision = this.#snapshot.revision + 1;
    const route = Object.freeze({ ...input, revision });
    const routes = this.#snapshot.routes.filter((candidate) => (
      candidate.routeKey !== input.routeKey
      || candidate.queryKind !== input.queryKind
    ));
    routes.push(route);
    if (routes.length > MAX_PINNED_CONSUMER_ROUTES) routes.shift();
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
  PinnedConsumerRegistrySession
>();

function getPinnedConsumerRegistrySession(
  client: WorkshopConsumerRegistryClient,
): PinnedConsumerRegistrySession {
  const existing = sessions.get(client);
  if (existing) return existing;
  const session = new PinnedConsumerRegistrySession();
  sessions.set(client, session);
  return session;
}

export function usePinnedConsumerRegistrySession(
  client: WorkshopConsumerRegistryClient,
): Readonly<{
  session: PinnedConsumerRegistrySession;
  snapshot: PinnedConsumerRegistrySnapshot;
}> {
  const session = getPinnedConsumerRegistrySession(client);
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getServerSnapshot,
  );
  return { session, snapshot };
}
