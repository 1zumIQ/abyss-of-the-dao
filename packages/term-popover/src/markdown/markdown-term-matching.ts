import type { Locale } from '@daoyuan/i18n/core';
import { createResolvedTermMatcher, type ResolvedTermMatcher } from '@daoyuan/content/terms/domain';
import {
  buildMarkdownTermCandidates,
  linkMapFromTerms,
  type MarkdownTermCandidate,
  type MarkdownTermLink,
} from './markdown-term-links';

export type MarkdownTermMatchingInput = Readonly<{
  locale: Locale;
  linkCharacters: boolean;
  characterNames: readonly string[];
  characterLinks?: readonly MarkdownTermLink[];
  loreLinks?: readonly MarkdownTermLink[];
  excludeNames: ReadonlySet<string> | readonly string[];
  excludeLoreTerms: readonly string[];
}>;

type MarkdownTermMatching = Readonly<{
  candidates: readonly MarkdownTermCandidate[];
  candidateById: ReadonlyMap<string, MarkdownTermCandidate>;
  /** One alternation over every candidate term; null without candidates. */
  matcher: ResolvedTermMatcher<MarkdownTermCandidate> | null;
}>;

type CacheNode = {
  readonly children: WeakMap<object, CacheNode>;
  readonly byLocale: Map<string, MarkdownTermMatching>;
};

const NONE: readonly never[] = Object.freeze([]);
const root: CacheNode = { children: new WeakMap(), byLocale: new Map() };
const linkMaps = new WeakMap<readonly MarkdownTermLink[], Map<string, MarkdownTermLink>>();
const EMPTY_LINK_MAP: ReadonlyMap<string, MarkdownTermLink> = new Map();

function childNode(node: CacheNode, key: object): CacheNode {
  let child = node.children.get(key);
  if (!child) {
    child = { children: new WeakMap(), byLocale: new Map() };
    node.children.set(key, child);
  }
  return child;
}

/** The term-to-link map of one link list, shared by every section reading that list. */
export function markdownLinkMap(links: readonly MarkdownTermLink[] | undefined): ReadonlyMap<string, MarkdownTermLink> {
  if (!links) return EMPTY_LINK_MAP;
  let map = linkMaps.get(links);
  if (!map) {
    map = linkMapFromTerms(links);
    linkMaps.set(links, map);
  }
  return map;
}

function buildMatching(input: MarkdownTermMatchingInput): MarkdownTermMatching {
  const characterLinkByTerm = markdownLinkMap(input.characterLinks);
  const characterTermNames = characterLinkByTerm.size > 0
    ? Array.from(characterLinkByTerm.keys())
    : input.characterNames;
  const candidates = buildMarkdownTermCandidates({
    locale: input.locale,
    characterNames: input.linkCharacters ? characterTermNames : [],
    characterLinks: input.linkCharacters ? input.characterLinks : undefined,
    loreLinks: input.loreLinks,
    excludeCharacterTerms: input.excludeNames instanceof Set ? input.excludeNames : new Set(input.excludeNames),
    excludeLoreTerms: new Set(input.excludeLoreTerms),
  });
  return {
    candidates,
    candidateById: new Map(candidates.map((candidate) => [candidate.id, candidate])),
    matcher: candidates.length > 0 ? createResolvedTermMatcher(candidates) : null,
  };
}

/**
 * Candidates and their matcher for one set of term inputs. A section that
 * remounts or re-renders with the same arrays (the narrowed candidates a
 * page's payload carries) reuses the built matcher instead of compiling the
 * alternation again. Entries live as long as their input arrays.
 */
export function markdownTermMatching(input: MarkdownTermMatchingInput): MarkdownTermMatching {
  const keys: readonly object[] = [
    input.linkCharacters ? input.characterLinks ?? NONE : NONE,
    input.linkCharacters ? input.characterNames : NONE,
    input.loreLinks ?? NONE,
    input.excludeNames,
    input.excludeLoreTerms,
  ];
  const node = keys.reduce<CacheNode>(childNode, root);
  let matching = node.byLocale.get(input.locale);
  if (!matching) {
    matching = buildMatching(input);
    node.byLocale.set(input.locale, matching);
  }
  return matching;
}
