'use client';

import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { portStep } from '@daoyuan/effect-kit/ports';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { fork, raiseDefects } from '@daoyuan/effect-kit/run';
import type { CatalogSearchOutcome } from '@daoyuan/search/contracts';
import type { SearchUnavailableReason } from '@daoyuan/search/provider';
import { reportWikiCatalogReadFailure } from '@/shared/catalog/http';
import type { WikiCatalogSearchProvider } from './search-provider';
import { useCatalogSearchSession, useCatalogSearchSessionRefresh } from './CatalogSearchSessionProvider';
import type { CatalogSearchSession } from './search-session';
import type { CatalogSearchIdentity } from './search-source';

type CatalogSearchProviderModule = typeof import('./search-provider');

function loadCatalogSearchProviderModule(): Promise<CatalogSearchProviderModule> {
  return import('./search-provider');
}

type CatalogSearchProviderLoader = Readonly<{
  /** True once the page was refreshed because its earlier session's resources were gone. */
  refreshed: boolean;
  load: Effect.Effect<WikiCatalogSearchProvider, unknown>;
  reset: Effect.Effect<void, unknown>;
  /** Reports why this search has no answer, once: every further query fails the same way until a retry. */
  report(error: unknown): void;
}>;

type SearchResourceSession = Pick<CatalogSearchSession, 'searchRevision' | 'token'>;

function createCatalogSearchProviderLoader(
  identity: CatalogSearchIdentity,
  session: SearchResourceSession | null,
  expectedKeys: readonly string[],
  refreshed: boolean,
): CatalogSearchProviderLoader {
  /** The shared load: a caller that stops waiting leaves it running for the others. */
  let loading: Fiber.Fiber<WikiCatalogSearchProvider, unknown> | undefined;
  let reported = false;

  return {
    refreshed,
    load: Effect.suspend(() => {
      if (session === null) return Effect.fail(new Error('The page supplied no Catalog search session'));
      // A failed load is forgotten, so the next preload or search loads again.
      // The module import always settles later, so the slot is set before that.
      loading ??= fork(portStep(loadCatalogSearchProviderModule).pipe(
        Effect.flatMap((providerModule) => portStep(() => (
          providerModule.getWikiCatalogSearchProvider(identity, session, expectedKeys)
        ))),
        Effect.onError(() => Effect.sync(() => {
          loading = undefined;
        })),
      ), { onFailure: raiseDefects });
      return Fiber.join(loading);
    }),
    reset: Effect.gen(function* () {
      if (session === null) return;
      const providerModule = yield* portStep(loadCatalogSearchProviderModule);
      providerModule.resetWikiCatalogSearchProvider(identity, session);
    }),
    report(error) {
      if (reported) return;
      reported = true;
      reportWikiCatalogReadFailure(error, { resource: 'search', ...identity });
    },
  };
}

export type CatalogSearchState =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'loading' }>
  | Readonly<Pick<Extract<CatalogSearchOutcome, { status: 'success' }>, 'hits' | 'provider'> & {
      status: 'ready';
      isUpdating: boolean;
    }>
  | Readonly<{
      status: 'error';
      recoverable: boolean;
      reason: SearchUnavailableReason;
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
  const router = useRouter();
  const session = useCatalogSearchSession(identity.sourceVersion);
  const refreshSession = useCatalogSearchSessionRefresh();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Readonly<{
    loader: CatalogSearchProviderLoader;
    query: string;
    includeContent: boolean;
    state: Extract<CatalogSearchState, { status: 'ready' | 'error' }>;
  }> | null>(null);
  // The session whose resources were gone. The page, or the session alone
  // when the page loaded it itself, is refreshed once to resolve current
  // revisions; it supplies a new session object when that lands.
  const [staleSession, setStaleSession] = useState<CatalogSearchSession | null>(null);
  const refreshRequested = useRef(false);
  const latest = useRef({ session, router, refreshSession });
  useEffect(() => {
    latest.current = { session, router, refreshSession };
  });
  const refreshed = staleSession !== null && session !== staleSession;
  const awaitingRefresh = staleSession !== null && session === staleSession;
  const providerLoader = useMemo(
    () => createCatalogSearchProviderLoader({
      scope: identity.scope,
      sourceVersion: identity.sourceVersion,
    }, session === null ? null : {
      searchRevision: session.searchRevision,
      token: session.token,
    }, expectedKeys, refreshed),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- An explicit retry or a landed refresh must replace the sticky provider loader even when its resource identity is unchanged; an unrelated re-render with an equal session must not.
    [
      attempt,
      expectedKeys,
      identity.scope,
      identity.sourceVersion,
      session?.searchRevision,
      session?.token,
      refreshed,
    ],
  );

  // A newer query, a new provider or unmounting interrupts the search, which aborts its signal.
  useScopedEffect(() => {
    if (!enabled) return undefined;
    const searching = Effect.flatMap(
      providerLoader.load,
      (provider) => portStep((signal) => provider.search(query, signal, { includeContent })),
    );
    const showFailed = (reason: SearchUnavailableReason) => {
      setResult({
        loader: providerLoader,
        query,
        includeContent,
        state: { status: 'error', reason, recoverable: reason === 'provider-failed' },
      });
    };
    const show = (outcome: Awaited<ReturnType<WikiCatalogSearchProvider['search']>>) => {
      if (
        outcome.status === 'unavailable'
        && outcome.reason === 'stale-resource'
        && !providerLoader.refreshed
      ) {
        if (refreshRequested.current) return;
        const { session: current, router: navigation, refreshSession: resolve } = latest.current;
        if (current !== null) {
          refreshRequested.current = true;
          setStaleSession(current);
          // A retained provider would keep requesting the gone resources.
          fork(providerLoader.reset.pipe(Effect.ensuring(Effect.sync(() => (resolve === null ? navigation.refresh() : resolve())))));
          return;
        }
      }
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
      showFailed(outcome.reason);
      providerLoader.report(outcome.error);
    };
    return searching.pipe(
      Effect.flatMap((outcome) => Effect.sync(() => show(outcome))),
      // A provider that fails to load or search is shown as a recoverable provider failure.
      Effect.catch((error) => Effect.sync(() => {
        showFailed('provider-failed');
        providerLoader.report(error);
      })),
      // A bug while showing the outcome stays a reported defect, but the search must not stay loading.
      Effect.tapDefect(() => Effect.sync(() => { showFailed('provider-failed'); })),
    );
  }, [enabled, includeContent, providerLoader, query]);

  const preload = useCallback(() => {
    // A preload only warms the provider; a failed load is forgotten, so the
    // search that needs it loads again and shows its failure.
    fork(providerLoader.load.pipe(Effect.flatMap((provider) => portStep(() => provider.preload())), Effect.ignore));
  }, [providerLoader]);
  const retry = useCallback(() => {
    const startNextAttempt = () => {
      setAttempt((value) => value + 1);
    };
    // The next attempt starts whether or not the reset settled cleanly.
    fork(Effect.exit(providerLoader.reset).pipe(Effect.andThen(Effect.sync(startNextAttempt))));
  }, [providerLoader]);

  const state = useMemo<CatalogSearchState>(() => {
    if (!enabled) return { status: 'idle' };
    if (awaitingRefresh) return { status: 'loading' };
    if (result?.loader === providerLoader && result.query === query && result.includeContent === includeContent) {
      return result.state;
    }
    if (result?.loader === providerLoader && result.includeContent === includeContent && result.state.status === 'ready') {
      return { ...result.state, isUpdating: true };
    }
    return { status: 'loading' };
  }, [awaitingRefresh, enabled, includeContent, providerLoader, query, result]);

  return { state, preload, retry };
}
