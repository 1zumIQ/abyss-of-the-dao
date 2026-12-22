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
import { workshopClientFailureDetails } from '@daoyuan/workshop-observability/browser-reporter';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import {
  consumerDirectoryPageCodec,
  consumerExactReleasePageCodec,
  consumerPackagePageCodec,
  consumerPublisherPageCodec,
  type ConsumerDirectoryPageV1,
  type ConsumerExactReleasePageV1,
  type ConsumerPackagePageV1,
  type ConsumerPublisherPageV1,
} from '@daoyuan/registry/domain/public-index-query';

import {
  readPinnedRoute,
  usePinnedRouteStore,
} from './pinned-route-store';
import {
  useWorkshopConsumerRegistry,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { portCall } from './effect-port';

type PinnedConsumerProjectionStatus =
  | 'loading'
  | 'ready'
  | 'failed'
  | 'not-found';

type PinnedConsumerProjection<Value> = Readonly<{
  projection: Value | null;
  failureReason: WorkshopRegistrySnapshotFailureReason | null;
  failure?: WorkshopFailureDetailsData | null;
  source: 'server' | 'registry' | 'none';
  status: PinnedConsumerProjectionStatus;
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

type PinnedProjectionOptions<Value> = Readonly<{
  routeKey: string;
  query: WorkshopConsumerRegistryQueryV1;
  initialProjection: unknown | null;
  decodeInitial(input: unknown): Value;
  decodeResult(result: WorkshopConsumerRegistryQueryResultV1): Value | null;
}>;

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
      fork(portCall(() => retry()).pipe(
        // A retry that could not run did not succeed; the session shows its failure.
        Effect.orElseSucceed(() => false),
        Effect.flatMap((succeeded) => Effect.sync(() => onSettled(succeeded))),
        Effect.ensuring(Effect.sync(() => { pending = false; })),
      ), { runner });
    },
  });
}

function usePinnedConsumerProjection<Value>({
  routeKey,
  query,
  initialProjection,
  decodeInitial,
  decodeResult,
}: PinnedProjectionOptions<Value>): PinnedConsumerProjection<Value> {
  const {
    consumerRegistry,
    failureReason,
    failure: registryFailure,
    readOnly,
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
  const [settled, setSettled] = useState<SettledProjection<Value> | null>(null);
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
  useScopedEffect(() => portCall(() => consumerRegistry.query(query)).pipe(
    Effect.flatMap((result) => Effect.try({
      try: () => {
        const projection = decodeResult(result);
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
    // Every failed read settles from the pinned cache or the server projection;
    // the session records and reports the Registry's own failures.
    Effect.catch((error) => Effect.sync(() => {
      const failure = workshopClientFailureDetails(error, {
        subsystem: 'registry', operation: 'query_consumer_registry',
      });
      const cached = pinnedSession.rememberFailure(routeKey, query.kind);
      if (cached !== null) {
        const projection = cached.result === null
          ? null
          : decodeResult(cached.result);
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
    decodeResult,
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
      interactive: ready && !readOnly && !retrying,
      retry,
      unavailable: false,
    });
  }

  if (cached !== null) {
    const projection = cached.result === null
      ? null
      : decodeResult(cached.result);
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
      unavailable: current.projection === null && registryStatus === 'failed' && !retrying,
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

function requireResult<ResultKind extends Exclude<
  WorkshopConsumerRegistryQueryResultV1['kind'],
  'not-found'
>>(
  result: WorkshopConsumerRegistryQueryResultV1,
  kind: ResultKind,
): Extract<WorkshopConsumerRegistryQueryResultV1, { kind: ResultKind }> | null {
  if (result.kind === 'not-found') return null;
  if (result.kind !== kind) {
    throw new TypeError('Consumer Registry returned a mismatched page projection');
  }
  return result as Extract<
    WorkshopConsumerRegistryQueryResultV1,
    { kind: ResultKind }
  >;
}

const decodeDirectoryInitial = (input: unknown): ConsumerDirectoryPageV1 => (
  consumerDirectoryPageCodec.decode(input).data
);
const decodeDirectoryResult = (
  result: WorkshopConsumerRegistryQueryResultV1,
): ConsumerDirectoryPageV1 | null => {
  const matched = requireResult(result, 'directory');
  return matched === null
    ? null
    : consumerDirectoryPageCodec.decode(matched.projection).data;
};

const decodePublisherInitial = (input: unknown): ConsumerPublisherPageV1 => (
  consumerPublisherPageCodec.decode(input).data
);
const decodePublisherResult = (
  result: WorkshopConsumerRegistryQueryResultV1,
): ConsumerPublisherPageV1 | null => {
  const matched = requireResult(result, 'publisher');
  return matched === null
    ? null
    : consumerPublisherPageCodec.decode(matched.projection).data;
};

const decodePackageInitial = (input: unknown): ConsumerPackagePageV1 => (
  consumerPackagePageCodec.decode(input).data
);
const decodePackageResult = (
  result: WorkshopConsumerRegistryQueryResultV1,
): ConsumerPackagePageV1 | null => {
  const matched = requireResult(result, 'latest-package');
  return matched === null
    ? null
    : consumerPackagePageCodec.decode(matched.projection).data;
};

const decodeExactReleaseInitial = (
  input: unknown,
): ConsumerExactReleasePageV1 => (
  consumerExactReleasePageCodec.decode(input).data
);
const decodeExactReleaseResult = (
  result: WorkshopConsumerRegistryQueryResultV1,
): ConsumerExactReleasePageV1 | null => {
  const matched = requireResult(result, 'exact-release');
  return matched === null
    ? null
    : consumerExactReleasePageCodec.decode(matched.projection).data;
};

export function usePinnedDirectoryProjection(options: Omit<
  PinnedProjectionOptions<ConsumerDirectoryPageV1>,
  'decodeInitial' | 'decodeResult'
>): PinnedConsumerProjection<ConsumerDirectoryPageV1> {
  return usePinnedConsumerProjection({
    ...options,
    decodeInitial: decodeDirectoryInitial,
    decodeResult: decodeDirectoryResult,
  });
}

export function usePinnedPublisherProjection(options: Omit<
  PinnedProjectionOptions<ConsumerPublisherPageV1>,
  'decodeInitial' | 'decodeResult'
>): PinnedConsumerProjection<ConsumerPublisherPageV1> {
  return usePinnedConsumerProjection({
    ...options,
    decodeInitial: decodePublisherInitial,
    decodeResult: decodePublisherResult,
  });
}

export function usePinnedPackageProjection(options: Omit<
  PinnedProjectionOptions<ConsumerPackagePageV1>,
  'decodeInitial' | 'decodeResult'
>): PinnedConsumerProjection<ConsumerPackagePageV1> {
  return usePinnedConsumerProjection({
    ...options,
    decodeInitial: decodePackageInitial,
    decodeResult: decodePackageResult,
  });
}

export function usePinnedExactReleaseProjection(options: Omit<
  PinnedProjectionOptions<ConsumerExactReleasePageV1>,
  'decodeInitial' | 'decodeResult'
>): PinnedConsumerProjection<ConsumerExactReleasePageV1> {
  return usePinnedConsumerProjection({
    ...options,
    decodeInitial: decodeExactReleaseInitial,
    decodeResult: decodeExactReleaseResult,
  });
}
