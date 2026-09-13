import type { SearchHit } from '@daoyuan/search/ranking';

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
      reason: 'stale-resource' | 'provider-failed';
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
  readonly reason: 'stale-resource' | 'provider-failed';

  constructor(
    reason: 'stale-resource' | 'provider-failed',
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
): 'stale-resource' | 'provider-failed' {
  return error instanceof SearchResourceUnavailableError
    ? error.reason
    : 'provider-failed';
}

export function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted', 'AbortError');
}

export function throwIfSearchAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortReason(signal);
}

export async function waitForSearchResource<T>(
  resource: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  throwIfSearchAborted(signal);
  return new Promise<T>((resolve, reject) => {
    // AbortSignal.reason is intentionally propagated by identity.
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    const onAbort = () => reject(abortReason(signal));
    signal.addEventListener('abort', onAbort, { once: true });
    void resource.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', onAbort);
    });
  });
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

  async function searchFallback(
    query: string,
    signal: AbortSignal,
    options?: SearchOptions,
  ): Promise<SearchOutcome<TKey, TPrimary | TFallback>> {
    throwIfSearchAborted(signal);
    return fallback.search(query, signal, options);
  }

  return Object.freeze({
    preload(): void {
      if (degraded) {
        fallback.preload();
        return;
      }
      primary.preload();
    },

    async search(
      query: string,
      signal: AbortSignal,
      options?: SearchOptions,
    ): Promise<SearchOutcome<TKey, TPrimary | TFallback>> {
      throwIfSearchAborted(signal);
      if (degraded) return searchFallback(query, signal, options);

      const outcome = await primary.search(query, signal, options);
      throwIfSearchAborted(signal);
      if (outcome.status === 'success' || outcome.reason === 'stale-resource') {
        return outcome;
      }

      degraded = true;
      return searchFallback(query, signal, options);
    },
  });
}
