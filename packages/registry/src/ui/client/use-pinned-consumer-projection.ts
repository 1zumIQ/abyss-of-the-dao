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
  const {
    session: pinnedSession,
    snapshot: pinnedSnapshot,
  } = usePinnedRouteStore(consumerRegistry);
  const cached = readPinnedRoute(pinnedSnapshot, routeKey, query.kind);
  const serverProjection = useMemo(() => (
    pinnedSnapshot.takeoverEstablished || initialProjection === null ? null : decodeInitial(initialProjection)
  ), [decodeInitial, initialProjection, pinnedSnapshot.takeoverEstablished]);
  const [failed, setFailed] = useState<{ routeKey: string; failure: WorkshopFailureDetailsData } | null>(null);
  const [requestRevision, setRequestRevision] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const runner = useEffectRunner();
  const [retryScheduler] = useState(() => createRegistryRetryScheduler(runner));
  const currentFailure = failed?.routeKey === routeKey ? failed.failure : null;
  const failure = registryFailure ?? currentFailure;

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

  // A client pins one immutable Index. Reuse its answer on remount and navigation,
  // including an authoritative absence. Failed reads still retry against that client.
  useScopedEffect(() => {
    const existing = readPinnedRoute(pinnedSession.getSnapshot(), routeKey, query.kind);
    if (existing?.status === 'ready' || existing?.status === 'not-found') {
      // With an Index pinned this only checks its expiry, which a timer paused by sleep can miss.
      void retryRegistry();
      return undefined;
    }
    return portStep(() => consumerRegistry.query(query)).pipe(
      Effect.flatMap((result) => Effect.try({
        try: () => {
          pageOf(result, kind);
          pinnedSession.rememberSuccess(routeKey, query.kind, result);
          setFailed(null);
        },
        catch: (cause) => cause,
      })),
      Effect.catch((error) => Effect.sync(() => {
        const context = { subsystem: 'registry', operation: 'query_consumer_registry' } as const;
        reportUnfiledWorkshopClientFailure(error, context);
        pinnedSession.rememberFailure(routeKey, query.kind);
        setFailed({ routeKey, failure: workshopClientFailureDetails(error, context) });
      })),
    );
  }, [consumerRegistry, kind, pinnedSession, query, requestRevision, retryRegistry, routeKey]);

  if (cached !== null) {
    const projection = cached.result === null ? null : pageOf(cached.result, kind);
    const ready = cached.status === 'ready';
    return Object.freeze({
      projection,
      failureReason,
      failure: ready ? registryFailure : failure,
      source: projection === null ? 'none' : 'registry',
      status: cached.status === 'not-found'
        ? 'not-found'
        : retrying ? 'loading' : ready ? 'ready' : 'failed',
      interactive: ready && registryStatus === 'ready' && !retrying,
      retry,
      unavailable: cached.status === 'closed' && !retrying,
    });
  }

  return Object.freeze({
    projection: serverProjection,
    failureReason,
    failure,
    source: serverProjection === null ? 'none' : 'server',
    status: currentFailure && !retrying ? 'failed' : 'loading',
    interactive: false,
    retry,
    unavailable: serverProjection === null && currentFailure !== null && !retrying,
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
