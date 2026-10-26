'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SearchHit } from '@daoyuan/search/ranking';
import type {
  CatalogSearchIdentity,
  WikiCatalogSearchProvider,
} from './search-provider';

type CatalogSearchProviderModule = typeof import('./search-provider');

function loadCatalogSearchProviderModule(): Promise<CatalogSearchProviderModule> {
  return import('./search-provider');
}

type CatalogSearchProviderLoader = Readonly<{
  load(): Promise<WikiCatalogSearchProvider>;
  reset(): Promise<void>;
}>;

function createCatalogSearchProviderLoader(
  identity: CatalogSearchIdentity,
  expectedKeys: readonly string[],
): CatalogSearchProviderLoader {
  let providerPromise: Promise<WikiCatalogSearchProvider> | undefined;

  return {
    load() {
      providerPromise ??= loadCatalogSearchProviderModule().then((providerModule) => (
        providerModule.getWikiCatalogSearchProvider(identity, expectedKeys)
      ));
      return providerPromise;
    },
    async reset() {
      const providerModule = await loadCatalogSearchProviderModule();
      providerModule.resetWikiCatalogSearchProvider(identity);
    },
  };
}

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
  includeContent = true,
}: Readonly<{
  identity: CatalogSearchIdentity;
  expectedKeys: readonly string[];
  query: string;
  enabled: boolean;
  includeContent?: boolean;
}>): Readonly<{
  state: CatalogSearchState;
  preload(): void;
  retry(): void;
}> {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Readonly<{
    loader: CatalogSearchProviderLoader;
    query: string;
    includeContent: boolean;
    state: Extract<CatalogSearchState, { status: 'ready' | 'error' }>;
  }> | null>(null);
  const providerLoader = useMemo(
    () => createCatalogSearchProviderLoader({
      generatedAt: identity.generatedAt,
      scope: identity.scope,
      sourceVersion: identity.sourceVersion,
    }, expectedKeys),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- An explicit retry must replace the sticky provider loader even when its resource identity is unchanged.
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
    void providerLoader.load().then((provider) => {
      if (controller.signal.aborted) return undefined;
      return provider.search(query, controller.signal, { includeContent });
    }).then((outcome) => {
      if (!outcome || controller.signal.aborted) return;
      if (outcome.status === 'success') {
        setResult({
          loader: providerLoader,
          query,
          includeContent,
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
        loader: providerLoader,
        query,
        includeContent,
        state: {
          status: 'error',
          reason: outcome.reason,
          recoverable: outcome.reason === 'provider-failed',
        },
      });
    }).catch(() => {
      if (!controller.signal.aborted) {
        setResult({
          loader: providerLoader,
          query,
          includeContent,
          state: {
            status: 'error',
            reason: 'provider-failed',
            recoverable: true,
          },
        });
      }
    });
    return () => controller.abort();
  }, [enabled, includeContent, providerLoader, query]);

  const preload = useCallback(() => {
    void providerLoader.load()
      .then((provider) => provider.preload())
      .catch(() => undefined);
  }, [providerLoader]);
  const retry = useCallback(() => {
    const startNextAttempt = () => {
      setAttempt((value) => value + 1);
    };
    void providerLoader.reset().then(startNextAttempt, startNextAttempt);
  }, [providerLoader]);

  const state = useMemo<CatalogSearchState>(() => {
    if (!enabled) return { status: 'idle' };
    if (result?.loader === providerLoader && result.query === query && result.includeContent === includeContent) {
      return result.state;
    }
    if (result?.loader === providerLoader && result.includeContent === includeContent && result.state.status === 'ready') {
      return { ...result.state, isUpdating: true };
    }
    return { status: 'loading' };
  }, [enabled, includeContent, providerLoader, query, result]);

  return { state, preload, retry };
}
