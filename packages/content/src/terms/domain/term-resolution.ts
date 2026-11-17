import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';

export type TermResolutionCandidate = {
  id: string;
  kind: WikiEntryKind;
  title: string;
  terms: readonly string[];
  href: string;
  priority?: number;
  category?: string;
  summary?: string;
  embedHref?: string;
};

export type TermResolution<TCandidate extends TermResolutionCandidate = TermResolutionCandidate> = {
  term: string;
  primary: TCandidate;
  alternatives: TCandidate[];
  candidates: TCandidate[];
};

export type ResolvedTermMatch<TCandidate extends TermResolutionCandidate = TermResolutionCandidate> = {
  start: number;
  end: number;
  text: string;
  primary: TCandidate;
  alternatives: TCandidate[];
  candidates: TCandidate[];
};

export type ResolvedTermMatcher<TCandidate extends TermResolutionCandidate = TermResolutionCandidate> = {
  findMatches(text: string, options?: { maxMatches?: number }): ResolvedTermMatch<TCandidate>[];
  getCandidate(id: string): TCandidate | undefined;
};

type IndexedTermCandidate<TCandidate extends TermResolutionCandidate> = {
  term: string;
  candidate: TCandidate;
};

const DEFAULT_CHARACTER_PRIORITY = 10;
const DEFAULT_LORE_PRIORITY = 20;

export function resolveTermCandidates<TCandidate extends TermResolutionCandidate>(
  term: string,
  candidates: readonly TCandidate[],
): TermResolution<TCandidate> | undefined {
  const cleanedTerm = term.trim();
  const matchingCandidates = candidates
    .filter((candidate) => candidate.terms.some((item) => item.trim() === cleanedTerm))
    .sort((a, b) => compareCandidatesForTerm(cleanedTerm, a, b));

  if (!cleanedTerm || matchingCandidates.length === 0) {
    return undefined;
  }

  return {
    term: cleanedTerm,
    primary: matchingCandidates[0],
    alternatives: matchingCandidates.slice(1),
    candidates: matchingCandidates,
  };
}

export function createResolvedTermMatcher<TCandidate extends TermResolutionCandidate>(
  candidates: readonly TCandidate[],
): ResolvedTermMatcher<TCandidate> {
  const candidatesById = normalizeCandidates(candidates);
  const resolutionsByTerm = buildResolutionsByTerm(candidatesById);
  const terms = Array.from(resolutionsByTerm.keys()).sort(compareTermsForRegex);
  const matcherRegex = terms.length > 0
    ? new RegExp(`(?=(${terms.map(escapeRegExp).join('|')}))`, 'y')
    : null;

  return {
    findMatches(text, options) {
      const maxMatches = normalizeMaxMatches(options?.maxMatches);
      if (!matcherRegex || maxMatches <= 0 || text.length === 0) {
        return [];
      }

      return collectAcceptedMatches(text, matcherRegex, resolutionsByTerm, maxMatches);
    },
    getCandidate(id) {
      return candidatesById.get(id);
    },
  };
}

function normalizeCandidates<TCandidate extends TermResolutionCandidate>(
  candidates: readonly TCandidate[],
): Map<string, TCandidate> {
  const candidatesById = new Map<string, TCandidate>();

  for (const candidate of candidates) {
    const existing = candidatesById.get(candidate.id);
    if (!existing) {
      candidatesById.set(candidate.id, {
        ...candidate,
        terms: normalizeTerms(candidate.terms),
      });
      continue;
    }

    candidatesById.set(candidate.id, {
      ...existing,
      terms: normalizeTerms([...existing.terms, ...candidate.terms]),
    });
  }

  return candidatesById;
}

function normalizeTerms(terms: readonly string[]): string[] {
  return Array.from(new Set(terms.map((term) => term.trim()).filter(Boolean)));
}

function buildResolutionsByTerm<TCandidate extends TermResolutionCandidate>(
  candidatesById: ReadonlyMap<string, TCandidate>,
): Map<string, TermResolution<TCandidate>> {
  const candidatesByTerm = new Map<string, IndexedTermCandidate<TCandidate>[]>();

  for (const candidate of candidatesById.values()) {
    for (const term of candidate.terms) {
      const entries = candidatesByTerm.get(term) ?? [];
      entries.push({ term, candidate });
      candidatesByTerm.set(term, entries);
    }
  }

  const resolutionsByTerm = new Map<string, TermResolution<TCandidate>>();
  for (const [term, entries] of candidatesByTerm) {
    const sortedCandidates = entries
      .map((entry) => entry.candidate)
      .sort((a, b) => compareCandidatesForTerm(term, a, b));
    resolutionsByTerm.set(term, {
      term,
      primary: sortedCandidates[0],
      alternatives: sortedCandidates.slice(1),
      candidates: sortedCandidates,
    });
  }

  return resolutionsByTerm;
}

function collectAcceptedMatches<TCandidate extends TermResolutionCandidate>(
  text: string,
  matcherRegex: RegExp,
  resolutionsByTerm: ReadonlyMap<string, TermResolution<TCandidate>>,
  maxMatches: number,
): ResolvedTermMatch<TCandidate>[] {
  const acceptedMatches: ResolvedTermMatch<TCandidate>[] = [];
  let bestMatch: ResolvedTermMatch<TCandidate> | undefined;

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
    const resolution = resolutionsByTerm.get(matchedTerm);
    if (!resolution) {
      continue;
    }

    const termMatch: ResolvedTermMatch<TCandidate> = {
      start: position,
      end: position + matchedTerm.length,
      text: matchedTerm,
      primary: resolution.primary,
      alternatives: resolution.alternatives,
      candidates: resolution.candidates,
    };
    if (!bestMatch || compareMatchesForOverlap(termMatch, bestMatch) < 0) {
      bestMatch = termMatch;
    }
  }

  if (bestMatch && acceptedMatches.length < maxMatches) {
    acceptedMatches.push(bestMatch);
  }

  return acceptedMatches;
}

function compareMatchesForOverlap(
  a: Pick<ResolvedTermMatch, 'start' | 'end'>,
  b: Pick<ResolvedTermMatch, 'start' | 'end'>,
): number {
  const lengthDelta = matchLength(b) - matchLength(a);
  if (lengthDelta !== 0) {
    return lengthDelta;
  }
  return a.start - b.start;
}

function matchLength(match: Pick<ResolvedTermMatch, 'start' | 'end'>): number {
  return match.end - match.start;
}

function compareCandidatesForTerm(
  term: string,
  a: TermResolutionCandidate,
  b: TermResolutionCandidate,
): number {
  const titleDelta = titleMatchRank(term, a) - titleMatchRank(term, b);
  if (titleDelta !== 0) {
    return titleDelta;
  }

  const priorityDelta = priorityValue(a) - priorityValue(b);
  if (priorityDelta !== 0) {
    return priorityDelta;
  }

  const kindDelta = kindRank(a.kind) - kindRank(b.kind);
  if (kindDelta !== 0) {
    return kindDelta;
  }

  return a.id.localeCompare(b.id);
}

function titleMatchRank(term: string, candidate: TermResolutionCandidate): number {
  return term === candidate.title ? 0 : 1;
}

function priorityValue(candidate: TermResolutionCandidate): number {
  if (candidate.priority !== undefined) {
    return candidate.priority;
  }
  return candidate.kind === 'character' ? DEFAULT_CHARACTER_PRIORITY : DEFAULT_LORE_PRIORITY;
}

function kindRank(kind: WikiEntryKind): number {
  return kind === 'character' ? 0 : 1;
}

function compareTermsForRegex(a: string, b: string): number {
  const lengthDelta = b.length - a.length;
  if (lengthDelta !== 0) {
    return lengthDelta;
  }
  return a.localeCompare(b);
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
