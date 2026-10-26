'use client';

import { useCallback, useMemo } from 'react';
import type { VersionKey } from '@daoyuan/content/versioning';
import { fortuneDescriptionsCodec } from '@/features/fortune/contracts';
import { fortuneDescriptionsPath } from '@/features/fortune/routes';
import { isRetryableWikiCatalogDataError } from '@/shared/catalog/http';
import { useWikiCatalogData } from '@/shared/catalog/use-wiki-catalog-data';

export type FortuneDescriptionsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; recoverable: boolean }
  | {
      status: 'ready';
      byFortuneId: ReadonlyMap<number, string>;
    };

export function useFortuneDescriptions({
  version,
  revision,
  expectedFortuneIds,
  enabled,
}: {
  version: VersionKey;
  revision: string;
  expectedFortuneIds: readonly number[];
  enabled: boolean;
}): {
  state: FortuneDescriptionsState;
  preload: () => void;
  retry: () => void;
} {
  const {
    data,
    error,
    isLoading,
    mutate,
    preload,
  } = useWikiCatalogData(
    fortuneDescriptionsPath(version, revision),
    fortuneDescriptionsCodec,
    { sourceVersion: version, revision },
    enabled,
  );

  const byFortuneId = useMemo(() => {
    if (data === undefined) return null;

    const descriptions = new Map(
      data.descriptions.map((entry) => [entry.id, entry.description]),
    );
    if (descriptions.size !== expectedFortuneIds.length) return null;
    if (expectedFortuneIds.some((id) => !descriptions.has(id))) return null;
    return descriptions;
  }, [data, expectedFortuneIds]);
  const hasInvalidClosure = data !== undefined && byFortuneId === null;

  const retry = useCallback(() => {
    void mutate();
  }, [mutate]);

  const state = useMemo<FortuneDescriptionsState>(() => {
    if (!enabled) return { status: 'idle' };
    if (byFortuneId) return { status: 'ready', byFortuneId };
    if ((error || hasInvalidClosure) && !isLoading) {
      return {
        status: 'error',
        recoverable: !hasInvalidClosure
          && isRetryableWikiCatalogDataError(error),
      };
    }
    return { status: 'loading' };
  }, [byFortuneId, enabled, error, hasInvalidClosure, isLoading]);

  return { state, preload, retry };
}
