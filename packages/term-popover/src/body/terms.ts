import type { CatalogTermLink, TermResolutionCandidate } from '@daoyuan/content/terms/domain';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';

/** A body's authored Markdown and what its text links: the same source draws it, resolves its terms and copies it. */
export type MarkdownBodySource = Readonly<{
  sourceKind: 'builtin' | 'workshop';
  value: string;
  characterLinks?: readonly CatalogTermLink[];
  loreLinks?: readonly CatalogTermLink[];
  /** Terms the body leaves unlinked: its own entry's. */
  excludeNames?: ReadonlySet<string> | readonly string[];
  excludeLoreTerms?: readonly string[];
}>;

export type MarkdownTermCandidate = TermResolutionCandidate & {
  link: CatalogTermLink;
};

export function buildMarkdownTermCandidates(
  { characterLinks, loreLinks, excludeNames, excludeLoreTerms }: Omit<MarkdownBodySource, 'sourceKind' | 'value'>,
): MarkdownTermCandidate[] {
  return [
    ...linkCandidates('character', characterLinks, new Set(excludeNames)),
    ...linkCandidates('lore', loreLinks, new Set(excludeLoreTerms)),
  ];
}

function linkCandidates(
  kind: WikiEntryKind,
  links: readonly CatalogTermLink[] = [],
  excludeTerms: ReadonlySet<string>,
): MarkdownTermCandidate[] {
  return links.flatMap((link): MarkdownTermCandidate[] => {
    const { target } = link;
    const lore = kind === 'lore' && target?.kind === 'lore' ? target.entry : undefined;
    const title = lore?.title
      ?? (kind === 'character' && target?.kind === 'character' ? target.name : firstTerm(link.terms));
    const terms = link.terms.map((term) => term.trim()).filter((term) => term && !excludeTerms.has(term));
    if (!title || terms.length === 0) return [];

    return [{
      // A link names its entry by its page: one href per entry, whatever source publishes it.
      id: `${kind}:${encodeURIComponent(link.href || title)}`,
      kind,
      title,
      terms,
      href: link.href,
      category: lore?.category,
      link,
    }];
  });
}

function firstTerm(terms: readonly string[]): string {
  return terms.find((term) => term.trim())?.trim() ?? '';
}
