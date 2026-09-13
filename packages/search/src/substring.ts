import {
  searchUnavailableReason,
  throwIfSearchAborted,
  type SearchOutcome,
  type SearchProvider,
  type SearchOptions,
} from '@daoyuan/search/provider';
import {
  isSearchMatchTier,
  type SearchMatchTier,
} from '@daoyuan/search/ranking';

export type SubstringSearchMatch<TKey extends string> = Readonly<{
  key: TKey;
  matchTier: SearchMatchTier;
  score: number;
}>;

export function createSubstringSearchProvider<
  TKey extends string,
  TProvider extends string,
>({
  provider,
  search,
}: Readonly<{
  provider: TProvider;
  search(
    query: string,
    signal: AbortSignal,
    options?: SearchOptions,
  ):
    | readonly SubstringSearchMatch<TKey>[]
    | Promise<readonly SubstringSearchMatch<TKey>[]>;
}>): SearchProvider<TKey, TProvider> {
  return Object.freeze({
    preload(): void {},

    async search(
      query: string,
      signal: AbortSignal,
      options?: SearchOptions,
    ): Promise<SearchOutcome<TKey, TProvider>> {
      throwIfSearchAborted(signal);
      try {
        const matches = await search(query, signal, options);
        throwIfSearchAborted(signal);
        const keys = new Set<TKey>();
        const hits = matches.map((match) => {
          if (
            keys.has(match.key)
            || !isSearchMatchTier(match.matchTier)
            || !Number.isFinite(match.score)
          ) {
            throw new TypeError('Invalid substring search match');
          }
          keys.add(match.key);
          return Object.freeze({ ...match, provider });
        });
        return Object.freeze({
          status: 'success',
          provider,
          hits: Object.freeze(hits),
        });
      } catch (error) {
        if (signal.aborted) throw signal.reason ?? error;
        return { status: 'unavailable', reason: searchUnavailableReason(error) };
      }
    },
  });
}
