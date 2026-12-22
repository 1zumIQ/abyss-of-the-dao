import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import type * as Fiber from 'effect/Fiber';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
import type { SearchHit } from '@daoyuan/search/ranking';

/** Why a search has no answer: its resources are no longer published, or reading them failed. */
export type SearchUnavailableReason = 'stale-resource' | 'provider-failed';

export type SearchOutcome<
  TKey extends string,
  TProvider extends string,
> =
  | Readonly<{
      status: 'success';
      provider: TProvider;
      hits: readonly SearchHit<TKey, TProvider>[];
    }>
  | Readonly<{
      status: 'unavailable';
      reason: SearchUnavailableReason;
    }>;

export type SearchOptions = Readonly<{ includeContent?: boolean }>;

export interface SearchProvider<
  TKey extends string,
  TProvider extends string,
> {
  preload(): void;
  search(
    query: string,
    signal: AbortSignal,
    options?: SearchOptions,
  ): Promise<SearchOutcome<TKey, TProvider>>;
}

export class SearchResourceUnavailableError extends Error {
  readonly reason: SearchUnavailableReason;

  constructor(
    reason: SearchUnavailableReason,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'SearchResourceUnavailableError';
    this.reason = reason;
  }
}

export function searchUnavailableReason(
  error: unknown,
): SearchUnavailableReason {
  return error instanceof SearchResourceUnavailableError
    ? error.reason
    : 'provider-failed';
}

/**
 * Shares one resource load across searches. Each caller joins the load, so an
 * interrupted search stops waiting without stopping the load another search
 * still needs. A failed load is forgotten (and `forget` runs), so the next
 * caller loads again. Calling the returned function starts the load if none
 * is pending, which is how a preload warms it.
 */
export function sharedSearchLoad<T>(
  load: () => Effect.Effect<T, unknown>,
  forget: () => void = () => {},
): () => Fiber.Fiber<T, unknown> {
  let pending: Fiber.Fiber<T, unknown> | undefined;
  return () => {
    if (pending) return pending;
    const fiber = fork(Effect.suspend(load), { onFailure: failureReachesJoiners });
    pending = fiber;
    fiber.addObserver((exit) => {
      if (Exit.isFailure(exit) && pending === fiber) {
        pending = undefined;
        forget();
      }
    });
    return fiber;
  };
}

/** A shared load's failure is the failure of each search that joins it; a preload joins none. */
function failureReachesJoiners(): void {}

/** A search outcome as the Promise a `SearchProvider` returns; aborting `signal` interrupts it. */
export function runSearch<TKey extends string, TProvider extends string>(
  search: Effect.Effect<SearchOutcome<TKey, TProvider>, unknown>,
  signal: AbortSignal,
): Promise<SearchOutcome<TKey, TProvider>> {
  return runPromise(search, { signal });
}

/** Another provider's search as one step; interrupting the step aborts it. */
export function searchStep<TKey extends string, TProvider extends string>(
  provider: SearchProvider<TKey, TProvider>,
  query: string,
  options?: SearchOptions,
): Effect.Effect<SearchOutcome<TKey, TProvider>, unknown> {
  return portStep((signal) => provider.search(query, signal, options));
}

export function createFallbackSearchProvider<
  TKey extends string,
  TPrimary extends string,
  TFallback extends string,
>({
  primary,
  fallback,
}: Readonly<{
  primary: SearchProvider<TKey, TPrimary>;
  fallback: SearchProvider<TKey, TFallback>;
}>): SearchProvider<TKey, TPrimary | TFallback> {
  let degraded = false;

  return Object.freeze({
    preload(): void {
      if (degraded) {
        fallback.preload();
        return;
      }
      primary.preload();
    },

    search(
      query: string,
      signal: AbortSignal,
      options?: SearchOptions,
    ): Promise<SearchOutcome<TKey, TPrimary | TFallback>> {
      return runSearch(Effect.gen(function* (): Effect.fn.Return<SearchOutcome<TKey, TPrimary | TFallback>, unknown> {
        if (degraded) return yield* searchStep(fallback, query, options);

        const outcome = yield* searchStep(primary, query, options);
        if (outcome.status === 'success' || outcome.reason === 'stale-resource') {
          return outcome;
        }

        degraded = true;
        return yield* searchStep(fallback, query, options);
      }), signal);
    },
  });
}
