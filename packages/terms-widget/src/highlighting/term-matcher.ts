import { createResolvedTermMatcher, type ResolvedTermMatch } from '@daoyuan/content/terms/domain';
import type { TermIndex, TermRecord } from '@daoyuan/content/terms/index';

export type TermMatch = ResolvedTermMatch<TermRecord>;
export type TermMatcher = ReturnType<typeof createTermMatcher>;
export type TermMatcherCapabilities = TermMatcher['capabilities'];

export function createTermMatcher(index: TermIndex) {
  const matcher = createResolvedTermMatcher(index.records);
  return {
    ...matcher,
    capabilities: {
      maxTermLength: matcher.maxTermLength,
      unstableSuffixLength: Math.max(0, matcher.maxTermLength - 1),
      matchingMode: 'longest-non-overlap' as const,
    },
  };
}
