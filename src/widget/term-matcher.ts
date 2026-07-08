import type { TermIndex, TermKind, TermRecord } from './term-index';

export type TermMatch = {
  start: number;
  end: number;
  text: string;
  recordId: string;
  record: TermRecord;
};

export type TermMatcher = {
  findMatches(text: string, options?: { maxMatches?: number }): TermMatch[];
  getRecord(recordId: string): TermRecord | undefined;
};

type TermCandidate = {
  term: string;
  recordId: string;
  record: TermRecord;
};

export function createTermMatcher(index: TermIndex): TermMatcher {
  const recordsById = normalizeRecords(index.records);
  const candidatesByTerm = buildCandidatesByTerm(recordsById);
  const terms = Array.from(candidatesByTerm.keys()).sort(compareTermsForRegex);
  const matcherRegex = terms.length > 0
    ? new RegExp(`(?=(${terms.map(escapeRegExp).join('|')}))`, 'y')
    : null;

  return {
    findMatches(text, options) {
      const maxMatches = normalizeMaxMatches(options?.maxMatches);
      if (!matcherRegex || maxMatches <= 0 || text.length === 0) {
        return [];
      }

      return collectAcceptedMatches(text, matcherRegex, candidatesByTerm, maxMatches);
    },
    getRecord(recordId) {
      return recordsById.get(recordId);
    },
  };
}

function normalizeRecords(records: readonly TermRecord[]): Map<string, TermRecord> {
  const recordsById = new Map<string, TermRecord>();

  for (const record of records) {
    const existing = recordsById.get(record.id);
    if (!existing) {
      recordsById.set(record.id, {
        ...record,
        terms: normalizeTerms(record.terms),
      });
      continue;
    }

    existing.terms = normalizeTerms([...existing.terms, ...record.terms]);
  }

  return recordsById;
}

function normalizeTerms(terms: readonly string[]): string[] {
  return Array.from(new Set(terms.map((term) => term.trim()).filter(Boolean)));
}

function buildCandidatesByTerm(recordsById: Map<string, TermRecord>): Map<string, TermCandidate> {
  const candidatesByTerm = new Map<string, TermCandidate>();

  for (const record of recordsById.values()) {
    for (const term of record.terms) {
      const candidate: TermCandidate = {
        term,
        recordId: record.id,
        record,
      };
      const current = candidatesByTerm.get(term);
      if (!current || compareCandidate(candidate, current) < 0) {
        candidatesByTerm.set(term, candidate);
      }
    }
  }

  return candidatesByTerm;
}

function collectAcceptedMatches(
  text: string,
  matcherRegex: RegExp,
  candidatesByTerm: Map<string, TermCandidate>,
  maxMatches: number,
): TermMatch[] {
  const acceptedMatches: TermMatch[] = [];
  let bestMatch: TermMatch | undefined;

  for (let position = 0; position < text.length; position += 1) {
    if (bestMatch && position >= bestMatch.end) {
      acceptedMatches.push(bestMatch);
      bestMatch = undefined;
      if (acceptedMatches.length >= maxMatches) {
        return acceptedMatches;
      }
    }

    matcherRegex.lastIndex = position;
    const match = matcherRegex.exec(text);
    if (!match) {
      continue;
    }

    const matchedTerm = match[1];
    const candidate = candidatesByTerm.get(matchedTerm);
    if (candidate) {
      const termMatch = {
        start: position,
        end: position + matchedTerm.length,
        text: matchedTerm,
        recordId: candidate.recordId,
        record: candidate.record,
      };
      if (!bestMatch || compareMatchesForOverlap(termMatch, bestMatch) < 0) {
        bestMatch = termMatch;
      }
    }
  }

  if (bestMatch && acceptedMatches.length < maxMatches) {
    acceptedMatches.push(bestMatch);
  }

  return acceptedMatches;
}

function compareMatchesForOverlap(a: TermMatch, b: TermMatch): number {
  const lengthDelta = matchLength(b) - matchLength(a);
  if (lengthDelta !== 0) {
    return lengthDelta;
  }
  return a.start - b.start;
}

function matchLength(match: TermMatch): number {
  return match.end - match.start;
}

function compareCandidate(a: TermCandidate, b: TermCandidate): number {
  const titleDelta = titleMatchRank(a) - titleMatchRank(b);
  if (titleDelta !== 0) {
    return titleDelta;
  }

  const priorityDelta = priorityValue(a.record.priority) - priorityValue(b.record.priority);
  if (priorityDelta !== 0) {
    return priorityDelta;
  }

  const kindDelta = kindRank(a.record.kind) - kindRank(b.record.kind);
  if (kindDelta !== 0) {
    return kindDelta;
  }

  return a.record.id.localeCompare(b.record.id);
}

function titleMatchRank(candidate: TermCandidate): number {
  return candidate.term === candidate.record.title ? 0 : 1;
}

function priorityValue(priority: number | undefined): number {
  return priority ?? Number.POSITIVE_INFINITY;
}

function normalizeMaxMatches(maxMatches: number | undefined): number {
  if (maxMatches === undefined) {
    return Number.POSITIVE_INFINITY;
  }
  if (!Number.isFinite(maxMatches)) {
    return maxMatches > 0 ? Number.POSITIVE_INFINITY : 0;
  }
  return Math.max(0, Math.trunc(maxMatches));
}

function kindRank(kind: TermKind): number {
  return kind === 'character' ? 0 : 1;
}

function compareTermsForRegex(a: string, b: string): number {
  const lengthDelta = b.length - a.length;
  if (lengthDelta !== 0) {
    return lengthDelta;
  }
  return a.localeCompare(b);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
