'use client';

import { useEffect, useMemo, useState } from 'react';

import { useWorkshopPreview } from '@/modules/local-preview/ui/session';
import type {
  WorkshopConsumerRegistryQueryResultV1,
  WorkshopConsumerRegistryQueryV1,
} from '@/modules/local-preview/worker';
import {
  consumerDirectoryPageCodec,
  consumerExactReleasePageCodec,
  consumerPackagePageCodec,
  consumerPublisherPageCodec,
  type ConsumerDirectoryPageV1,
  type ConsumerExactReleasePageV1,
  type ConsumerPackagePageV1,
  type ConsumerPublisherPageV1,
} from '@/modules/registry/domain';

export type PinnedConsumerProjectionStatus =
  | 'loading'
  | 'ready'
  | 'failed'
  | 'not-found';

export type PinnedConsumerProjection<Value> = Readonly<{
  projection: Value | null;
  source: 'server' | 'worker' | 'none';
  status: PinnedConsumerProjectionStatus;
  interactive: boolean;
}>;

type SettledProjection<Value> = Readonly<{
  routeKey: string;
  projection: Value | null;
  status: 'ready' | 'failed' | 'not-found';
}>;

type PinnedProjectionOptions<Value> = Readonly<{
  routeKey: string;
  query: WorkshopConsumerRegistryQueryV1;
  initialProjection: unknown | null;
  decodeInitial(input: unknown): Value;
  decodeResult(result: WorkshopConsumerRegistryQueryResultV1): Value | null;
}>;

function usePinnedConsumerProjection<Value>({
  routeKey,
  query,
  initialProjection,
  decodeInitial,
  decodeResult,
}: PinnedProjectionOptions<Value>): PinnedConsumerProjection<Value> {
  const { consumerRegistry, state } = useWorkshopPreview();
  const serverProjection = useMemo(() => (
    initialProjection === null ? null : decodeInitial(initialProjection)
  ), [decodeInitial, initialProjection]);
  const [settled, setSettled] = useState<SettledProjection<Value> | null>(null);
  const current = settled?.routeKey === routeKey ? settled : null;

  useEffect(() => {
    let currentRequest = true;
    void consumerRegistry.query(query).then((result) => {
      if (!currentRequest) return;
      const projection = decodeResult(result);
      setSettled(Object.freeze({
        routeKey,
        projection,
        status: projection === null ? 'not-found' : 'ready',
      }));
    }).catch(() => {
      if (!currentRequest) return;
      setSettled(Object.freeze({
        routeKey,
        projection: serverProjection,
        status: 'failed',
      }));
    });
    return () => {
      currentRequest = false;
    };
  }, [consumerRegistry, decodeResult, query, routeKey, serverProjection]);

  if (current) {
    return Object.freeze({
      projection: current.projection,
      source: current.status === 'failed'
        ? serverProjection === null ? 'none' : 'server'
        : current.projection === null ? 'none' : 'worker',
      status: current.status,
      interactive: current.status === 'ready' && !state.readOnly,
    });
  }

  return Object.freeze({
    projection: serverProjection,
    source: serverProjection === null ? 'none' : 'server',
    status: 'loading',
    interactive: false,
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
