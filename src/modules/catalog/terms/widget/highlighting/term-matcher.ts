import {
  createResolvedTermMatcher,
  type ResolvedTermMatch,
} from '@/modules/catalog/terms/domain';
import type { TermIndex, TermRecord } from '@/modules/catalog/terms/index';

export type TermMatch = {
  start: number;
  end: number;
  text: string;
  recordId: string;
  record: TermRecord;
  alternatives: TermRecord[];
  records: TermRecord[];
};

export type TermMatcherCapabilities = {
  maxTermLength: number;
  unstableSuffixLength: number;
  matchingMode: 'longest-non-overlap';
};

export type TermMatcher = {
  findMatches(text: string, options?: { maxMatches?: number }): TermMatch[];
  getRecord(recordId: string): TermRecord | undefined;
  capabilities: TermMatcherCapabilities;
};

export function createTermMatcher(index: TermIndex): TermMatcher {
  const matcher = createResolvedTermMatcher(index.records);
  const capabilities = computeTermMatcherCapabilities(index.records);

  return {
    findMatches(text, options) {
      return matcher.findMatches(text, options).map(toTermMatch);
    },
    getRecord(recordId) {
      return matcher.getCandidate(recordId);
    },
    capabilities,
  };
}

export function computeTermMatcherCapabilities(
  records: readonly Pick<TermRecord, 'terms'>[],
): TermMatcherCapabilities {
  let maxTermLength = 0;

  for (const record of records) {
    for (const term of record.terms) {
      const normalized = term.trim();
      if (normalized.length > maxTermLength) {
        maxTermLength = normalized.length;
      }
    }
  }

  return {
    maxTermLength,
    unstableSuffixLength: Math.max(0, maxTermLength - 1),
    matchingMode: 'longest-non-overlap',
  };
}

function toTermMatch(match: ResolvedTermMatch<TermRecord>): TermMatch {
  return {
    start: match.start,
    end: match.end,
    text: match.text,
    recordId: match.primary.id,
    record: match.primary,
    alternatives: match.alternatives,
    records: match.candidates,
  };
}
