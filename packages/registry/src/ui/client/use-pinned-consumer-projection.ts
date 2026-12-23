'use client';

import * as Effect from 'effect/Effect';
import {
  useCallback,
  useMemo,
  useState,
} from 'react';

import { useEffectRunner, useScopedEffect } from '@daoyuan/effect-kit/react';
import { fork, type EffectRunner } from '@daoyuan/effect-kit/run';

import type {
  WorkshopConsumerRegistryQueryResultV1,
  WorkshopConsumerRegistryQueryV1,
} from '@daoyuan/registry/client';
import type {
  WorkshopRegistrySnapshotFailureReason,
} from '@daoyuan/domain/registry/consumer-failure';
import {
  reportUnfiledWorkshopClientFailure,
  workshopClientFailureDetails,
} from '@daoyuan/workshop-observability/browser-reporter';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import {
  consumerDirectoryPageCodec,
  consumerExactReleasePageCodec,
  consumerPackagePageCodec,
  consumerPublisherPageCodec,
} from '@daoyuan/registry/domain/public-index-query';

import type { ConsumerRegistryProjectionStatus } from '@daoyuan/registry/action-slots';
import {
  readPinnedRoute,
  usePinnedRouteStore,
} from './pinned-route-store';
import {
  useWorkshopConsumerRegistry,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { portStep } from '@daoyuan/effect-kit/ports';

type PinnedConsumerProjection<Value> = Readonly<{
  projection: Value | null;
  failureReason: WorkshopRegistrySnapshotFailureReason | null;
  failure?: WorkshopFailureDetailsData | null;
  source: 'server' | 'registry' | 'none';
  status: ConsumerRegistryProjectionStatus;
  interactive: boolean;
  unavailable: boolean;
  retry: () => void;
}>;

type SettledProjection<Value> = Readonly<{
  cacheRevision: number | null;
  owner: 'server' | 'registry' | 'closed';
  routeKey: string;
  projection: Value | null;
  status: 'ready' | 'failed' | 'not-found';
  /** The failed read, for a page whose Registry itself did not fail. */
  failure?: WorkshopFailureDetailsData;
}>;

type PinnedProjectionOptions = Readonly<{
  routeKey: string;
  query: WorkshopConsumerRegistryQueryV1;
  initialProjection: unknown | null;
}>;

type ConsumerPages = {
  [Result in Exclude<WorkshopConsumerRegistryQueryResultV1, { kind: 'not-found' }> as Result['kind']]:
  Result['projection'];
};
type ConsumerPageKind = keyof ConsumerPages;

type RegistryRetryScheduler = Readonly<{
  run(
    retry: () => Promise<boolean>,
    onStarted: () => void,
    onSettled: (succeeded: boolean) => void,
  ): void;
}>;

/** Runs one Registry retry at a time; a request while one runs is dropped. */
function createRegistryRetryScheduler(runner: EffectRunner): RegistryRetryScheduler {
  let pending = false;
  return Object.freeze({
    run(
      retry: () => Promise<boolean>,
      onStarted: () => void,
      onSettled: (succeeded: boolean) => void,
    ): void {
      if (pending) return;
      pending = true;
      onStarted();
      fork(portStep(() => retry()).pipe(
        // A retry that could not run did not succeed; the session shows its failure.
        Effect.orElseSucceed(() => false),
        Effect.flatMap((succeeded) => Effect.sync(() => onSettled(succeeded))),
        Effect.ensuring(Effect.sync(() => { pending = false; })),
      ), { runner });
    },
  });
}

function isPageResult<Kind extends ConsumerPageKind>(
  result: WorkshopConsumerRegistryQueryResultV1,
  kind: Kind,
): result is WorkshopConsumerRegistryQueryResultV1 & { kind: Kind; projection: ConsumerPages[Kind] } {
  return result.kind === kind;
}

/** The page a query answered, or null when the Registry has no such resource. */
function pageOf<Kind extends ConsumerPageKind>(
  result: WorkshopConsumerRegistryQueryResultV1,
  kind: Kind,
): ConsumerPages[Kind] | null {
  if (result.kind === 'not-found') return null;
  if (!isPageResult(result, kind)) {
    throw new TypeError('Consumer Registry returned a mismatched page projection');
  }
  return result.projection;
}

/**
 * `decodeInitial` reads the server's Envelope, which can come from an older
 * build; the in-page Registry answers with pages its session has validated.
 */
function usePinnedConsumerProjection<Kind extends ConsumerPageKind>(
  kind: Kind,
  decodeInitial: (input: unknown) => ConsumerPages[Kind],
  { routeKey, query, initialProjection }: PinnedProjectionOptions,
): PinnedConsumerProjection<ConsumerPages[Kind]> {
  const {
    consumerRegistry,
    failureReason,
    failure: registryFailure,
    retry: retryRegistry,
    status: registryStatus,
  } = useWorkshopConsumerRegistry();
  const serverProjection = useMemo(() => (
    initialProjection === null ? null : decodeInitial(initialProjection)
  ), [decodeInitial, initialProjection]);
  const {
    session: pinnedSession,
    snapshot: pinnedSnapshot,
  } = usePinnedRouteStore(consumerRegistry);
  const [settled, setSettled] = useState<SettledProjection<ConsumerPages[Kind]> | null>(null);
  const [requestRevision, setRequestRevision] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const runner = useEffectRunner();
  const [retryScheduler] = useState(() => createRegistryRetryScheduler(runner));
  const current = settled?.routeKey === routeKey ? settled : null;
  const failure = registryFailure ?? current?.failure ?? null;

  const retry = useCallback((): void => {
    retryScheduler.run(
      retryRegistry,
      () => setRetrying(true),
      (succeeded) => {
        setRetrying(false);
        if (succeeded || registryStatus === 'expired') {
          setRequestRevision((currentRevision) => currentRevision + 1);
        }
      },
    );
  }, [registryStatus, retryRegistry, retryScheduler]);

  // A newer route, query or retry interrupts the read, so only the current one settles.
  useScopedEffect(() => portStep(() => consumerRegistry.query(query)).pipe(
    Effect.flatMap((result) => Effect.try({
      try: () => {
        const projection = pageOf(result, kind);
        const cached = pinnedSession.rememberSuccess(
          routeKey,
          query.kind,
          result,
        );
        setSettled(Object.freeze({
          cacheRevision: cached.revision,
          owner: 'registry',
          routeKey,
          projection,
          status: projection === null ? 'not-found' : 'ready',
        }));
      },
      catch: (cause) => cause,
    })),
    // Every failed read settles from the pinned cache or the server projection.
    // The session files the Registry's own failures; one it did not see is reported here.
    Effect.catch((error) => Effect.sync(() => {
      const context = { subsystem: 'registry', operation: 'query_consumer_registry' } as const;
      reportUnfiledWorkshopClientFailure(error, context);
      const failure = workshopClientFailureDetails(error, context);
      const cached = pinnedSession.rememberFailure(routeKey, query.kind);
      if (cached !== null) {
        const projection = cached.result === null
          ? null
          : pageOf(cached.result, kind);
        setSettled(Object.freeze({
          cacheRevision: cached.revision,
          owner: cached.status === 'closed' ? 'closed' : 'registry',
          routeKey,
          projection,
          status: cached.status === 'not-found' ? 'not-found' : 'failed',
          failure,
        }));
        return;
      }
      setSettled(Object.freeze({
        cacheRevision: null,
        owner: 'server',
        routeKey,
        projection: serverProjection,
        status: 'failed',
        failure,
      }));
    })),
  ), [
    consumerRegistry,
    kind,
    pinnedSession,
    query,
    requestRevision,
    routeKey,
    serverProjection,
  ]);

  const cached = readPinnedRoute(
    pinnedSnapshot,
    routeKey,
    query.kind,
  );
  if (
    current?.owner === 'registry'
    && cached?.revision === current.cacheRevision
  ) {
    const ready = cached.status === 'ready';
    return Object.freeze({
      projection: current.projection,
      failureReason,
      failure,
      source: current.projection === null ? 'none' : 'registry',
      status: cached.status === 'not-found'
        ? 'not-found'
        : retrying ? 'loading' : ready ? 'ready' : 'failed',
      interactive: ready && registryStatus === 'ready' && !retrying,
      retry,
      unavailable: false,
    });
  }

  if (cached !== null) {
    const projection = cached.result === null
      ? null
      : pageOf(cached.result, kind);
    if (cached.status === 'closed') {
      return Object.freeze({
        projection: null,
        failureReason,
        failure,
        source: 'none',
        status: retrying ? 'loading' : 'failed',
        interactive: false,
        retry,
        unavailable: !retrying,
      });
    }
    const cacheOnly = cached.status === 'ready';
    return Object.freeze({
      projection,
      failureReason,
      failure,
      source: projection === null ? 'none' : 'registry',
      status: cached.status === 'not-found'
        ? 'not-found'
        : retrying || cacheOnly ? 'loading' : 'failed',
      interactive: false,
      retry,
      unavailable: false,
    });
  }

  if (pinnedSnapshot.takeoverEstablished) {
    const supersededServerFailure = current?.owner === 'server';
    return Object.freeze({
      projection: null,
      failureReason,
      failure,
      source: 'none',
      status: supersededServerFailure && !retrying ? 'failed' : 'loading',
      interactive: false,
      retry,
      unavailable: supersededServerFailure && !retrying,
    });
  }

  if (current?.owner === 'server') {
    return Object.freeze({
      projection: current.projection,
      failureReason,
      failure,
      source: current.projection === null ? 'none' : 'server',
      status: retrying ? 'loading' : current.status,
      interactive: false,
      retry,
      // A failed query is no answer: it never says the resource is missing.
      unavailable: current.projection === null && current.status === 'failed' && !retrying,
    });
  }

  return Object.freeze({
    projection: serverProjection,
    failureReason,
    failure,
    source: serverProjection === null ? 'none' : 'server',
    status: 'loading',
    interactive: false,
    retry,
    unavailable: false,
  });
}

const decodeDirectoryInitial = (input: unknown) => consumerDirectoryPageCodec.decode(input).data;
const decodePublisherInitial = (input: unknown) => consumerPublisherPageCodec.decode(input).data;
const decodePackageInitial = (input: unknown) => consumerPackagePageCodec.decode(input).data;
const decodeExactReleaseInitial = (input: unknown) => consumerExactReleasePageCodec.decode(input).data;

export function usePinnedDirectoryProjection(options: PinnedProjectionOptions) {
  return usePinnedConsumerProjection('directory', decodeDirectoryInitial, options);
}

export function usePinnedPublisherProjection(options: PinnedProjectionOptions) {
  return usePinnedConsumerProjection('publisher', decodePublisherInitial, options);
}

export function usePinnedPackageProjection(options: PinnedProjectionOptions) {
  return usePinnedConsumerProjection('latest-package', decodePackageInitial, options);
}

export function usePinnedExactReleaseProjection(options: PinnedProjectionOptions) {
  return usePinnedConsumerProjection('exact-release', decodeExactReleaseInitial, options);
}
