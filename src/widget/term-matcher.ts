import {
  createResolvedTermMatcher,
  type ResolvedTermMatch,
} from '../domain/term-resolution';
import type { TermIndex, TermRecord } from './term-index';

export type TermMatch = {
  start: number;
  end: number;
  text: string;
  recordId: string;
  record: TermRecord;
  alternatives: TermRecord[];
  records: TermRecord[];
};

export type TermMatcher = {
  findMatches(text: string, options?: { maxMatches?: number }): TermMatch[];
  getRecord(recordId: string): TermRecord | undefined;
};

export function createTermMatcher(index: TermIndex): TermMatcher {
  const matcher = createResolvedTermMatcher(index.records);

  return {
    findMatches(text, options) {
      return matcher.findMatches(text, options).map(toTermMatch);
    },
    getRecord(recordId) {
      return matcher.getCandidate(recordId);
    },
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
