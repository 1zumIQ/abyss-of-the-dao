'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SearchHit } from '@daoyuan/search/ranking';

import {
  getWikiCatalogSearchProvider,
  resetWikiCatalogSearchProvider,
  type CatalogSearchIdentity,
} from './provider';

export type CatalogSearchState =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'loading' }>
  | Readonly<{
      status: 'ready';
      hits: readonly SearchHit<string, 'orama' | 'substring'>[];
      provider: 'orama' | 'substring';
      isUpdating: boolean;
    }>
  | Readonly<{
      status: 'error';
      recoverable: boolean;
      reason: 'stale-resource' | 'provider-failed';
    }>;

export type CatalogSearchProgress = 'initial-loading' | 'updating' | null;

export function getCatalogSearchProgress(
  state: CatalogSearchState,
): CatalogSearchProgress {
  if (state.status === 'loading') return 'initial-loading';
  if (state.status === 'ready' && state.isUpdating) return 'updating';
  return null;
}

export function useCatalogSearch({
  identity,
  expectedKeys,
  query,
  enabled,
}: Readonly<{
  identity: CatalogSearchIdentity;
  expectedKeys: readonly string[];
  query: string;
  enabled: boolean;
}>): Readonly<{
  state: CatalogSearchState;
  preload(): void;
  retry(): void;
}> {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Readonly<{
    provider: object;
    query: string;
    state: Extract<CatalogSearchState, { status: 'ready' | 'error' }>;
  }> | null>(null);
  const provider = useMemo(
    () => getWikiCatalogSearchProvider(identity, expectedKeys),
    // attempt intentionally replaces the sticky provider after an explicit retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      attempt,
      expectedKeys,
      identity.generatedAt,
      identity.scope,
      identity.sourceVersion,
    ],
  );

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();
    void provider.search(query, controller.signal).then((outcome) => {
      if (controller.signal.aborted) return;
      if (outcome.status === 'success') {
        setResult({
          provider,
          query,
          state: {
            status: 'ready',
            hits: outcome.hits,
            provider: outcome.provider,
            isUpdating: false,
          },
        });
        return;
      }
      setResult({
        provider,
        query,
        state: {
          status: 'error',
          reason: outcome.reason,
          recoverable: outcome.reason === 'provider-failed',
        },
      });
    }).catch(() => {
      if (!controller.signal.aborted) {
        setResult({
          provider,
          query,
          state: {
            status: 'error',
            reason: 'provider-failed',
            recoverable: true,
          },
        });
      }
    });
    return () => controller.abort();
  }, [enabled, provider, query]);

  const preload = useCallback(() => provider.preload(), [provider]);
  const retry = useCallback(() => {
    resetWikiCatalogSearchProvider(identity);
    setAttempt((value) => value + 1);
  }, [identity]);

  const state = useMemo<CatalogSearchState>(() => {
    if (!enabled) return { status: 'idle' };
    if (result?.provider === provider && result.query === query) {
      return result.state;
    }
    if (result?.provider === provider && result.state.status === 'ready') {
      return { ...result.state, isUpdating: true };
    }
    return { status: 'loading' };
  }, [enabled, provider, query, result]);

  return { state, preload, retry };
}
