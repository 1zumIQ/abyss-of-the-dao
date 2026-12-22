import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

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

export type ResolvedTermMatch<TCandidate extends TermResolutionCandidate = TermResolutionCandidate> =
  Omit<TermResolution<TCandidate>, 'term'> & { start: number; end: number; text: string };

type ResolvedTermMatchOptions = {
  maxMatches?: number;
  /** Trimmed terms never matched; a shorter term inside an excluded one still matches. */
  excludeTerms?: ReadonlySet<string>;
};

export type ResolvedTermMatcher<TCandidate extends TermResolutionCandidate = TermResolutionCandidate> = {
  readonly maxTermLength: number;
  findMatches(text: string, options?: ResolvedTermMatchOptions): ResolvedTermMatch<TCandidate>[];
  getCandidate(id: string): TCandidate | undefined;
  /** The resolution of one term among the normalized candidates, as `findMatches` resolves it. */
  resolveTerm(term: string): TermResolution<TCandidate> | undefined;
};

type IndexedTermCandidate<TCandidate extends TermResolutionCandidate> = {
  term: string;
  candidate: TCandidate;
};

/** One UTF-16 code unit of a term prefix; `resolution` marks a complete term. */
type TermTrieNode<TCandidate extends TermResolutionCandidate> = {
  children: Map<number, TermTrieNode<TCandidate>> | undefined;
  resolution: TermResolution<TCandidate> | undefined;
};

type TermTrie<TCandidate extends TermResolutionCandidate> = Map<number, TermTrieNode<TCandidate>>;

/** `String.prototype.localeCompare` without arguments compares with the default locale's collator. */
const DEFAULT_COLLATOR = new Intl.Collator();

/** The priority of a candidate that names none, by kind; the lower one wins an ambiguous term. */
export function defaultTermPriority(kind: WikiEntryKind): number {
  return kind === 'character' ? 10 : 20;
}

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
  const { trie, maxTermLength } = buildTermTrie(resolutionsByTerm);
  const firstCodes = new Uint8Array(65536);
  for (const code of trie.keys()) firstCodes[code] = 1;

  return {
    maxTermLength,
    findMatches(text, options) {
      const maxMatches = normalizeMaxMatches(options?.maxMatches);
      if (trie.size === 0 || maxMatches <= 0 || text.length === 0) {
        return [];
      }

      return collectAcceptedMatches(text, trie, firstCodes, maxMatches, options?.excludeTerms);
    },
    getCandidate(id) {
      return candidatesById.get(id);
    },
    resolveTerm(term) {
      return resolutionsByTerm.get(term.trim());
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

function buildTermTrie<TCandidate extends TermResolutionCandidate>(
  resolutionsByTerm: ReadonlyMap<string, TermResolution<TCandidate>>,
) {
  const trie: TermTrie<TCandidate> = new Map();
  let maxTermLength = 0;

  for (const [term, resolution] of resolutionsByTerm) {
    maxTermLength = Math.max(maxTermLength, term.length);
    let children = trie;
    let node: TermTrieNode<TCandidate> | undefined;
    for (let index = 0; index < term.length; index += 1) {
      const code = term.charCodeAt(index);
      node = children.get(code);
      if (!node) {
        node = { children: undefined, resolution: undefined };
        children.set(code, node);
      }
      if (index < term.length - 1) {
        node.children ??= new Map();
        children = node.children;
      }
    }
    if (node) {
      node.resolution = resolution;
    }
  }

  return { trie, maxTermLength };
}

/**
 * Scans `text` once: at each position the longest term starting there is a
 * candidate, and of overlapping candidates the longest, then the earliest,
 * is accepted.
 */
function collectAcceptedMatches<TCandidate extends TermResolutionCandidate>(
  text: string,
  trie: TermTrie<TCandidate>,
  firstCodes: Uint8Array,
  maxMatches: number,
  excludeTerms: ReadonlySet<string> | undefined,
): ResolvedTermMatch<TCandidate>[] {
  const acceptedMatches: ResolvedTermMatch<TCandidate>[] = [];
  let bestMatch: ResolvedTermMatch<TCandidate> | undefined;

  for (let position = 0; position < text.length; position += 1) {
    while (position < text.length && !firstCodes[text.charCodeAt(position)]) position++;
    if (position === text.length) break;
    if (bestMatch && position >= bestMatch.end) {
      acceptedMatches.push(bestMatch);
      bestMatch = undefined;
      if (acceptedMatches.length >= maxMatches) {
        return acceptedMatches;
      }
    }

    let node = trie.get(text.charCodeAt(position));
    if (!node) {
      continue;
    }

    let resolution: TermResolution<TCandidate> | undefined;
    let cursor = position;
    while (node) {
      cursor += 1;
      if (node.resolution && !excludeTerms?.has(node.resolution.term)) {
        resolution = node.resolution;
      }
      if (!node.children || cursor >= text.length) {
        break;
      }
      node = node.children.get(text.charCodeAt(cursor));
    }
    if (!resolution) {
      continue;
    }

    const termMatch: ResolvedTermMatch<TCandidate> = {
      start: position,
      end: position + resolution.term.length,
      text: resolution.term,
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

  // The collator ties ids that differ only by canonical equivalence or an
  // ignorable code point; code units keep the order total.
  return DEFAULT_COLLATOR.compare(a.id, b.id) || compareUtf16CodeUnits(a.id, b.id);
}

function titleMatchRank(term: string, candidate: TermResolutionCandidate): number {
  return term === candidate.title ? 0 : 1;
}

function priorityValue(candidate: TermResolutionCandidate): number {
  return candidate.priority ?? defaultTermPriority(candidate.kind);
}

function kindRank(kind: WikiEntryKind): number {
  return kind === 'character' ? 0 : 1;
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
