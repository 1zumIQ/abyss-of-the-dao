'use client';

import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import type { CharacterLinkEntry } from '@daoyuan/content/character/domain';
import type { LoreIndexEntry } from '@daoyuan/content/lore/domain';
import { buildCharacterTermLinks, buildLoreTermLinks } from '@daoyuan/content/terms/domain';
import { LoreEntryBottomNavigation } from '@/features/lore/LoreSearchNavigation';
import { MarkdownSection, type MarkdownTermLink } from '@/shared/terms/MarkdownSection';
import { LoreEntryFacts } from './LoreEntryFacts';
import { LorePageSeparator } from "./LorePageSeparator";
import { loreEntryView, useLoreSourceLabel, type LoreEntrySource } from './lore-source';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';

type LoreEntryPageProps = {
  source: LoreEntrySource;
  /** A builtin entry's version: the entries and characters its body links, and its neighbours in the version's order. */
  entries?: readonly LoreIndexEntry[];
  characterLinks?: readonly CharacterLinkEntry[];
  previousEntry?: LoreIndexEntry | null;
  nextEntry?: LoreIndexEntry | null;
};

const NO_TERM_LINKS: readonly MarkdownTermLink[] = [];

export function LoreEntryPage({
  source,
  entries = [],
  characterLinks = [],
  previousEntry = null,
  nextEntry = null,
}: LoreEntryPageProps) {
  const t = useTranslations(messages);
  const sourceLabel = useLoreSourceLabel(source);
  const view = loreEntryView(source);
  const version = source.kind === 'builtin' ? source.version : null;
  const loreLinks = version === null ? NO_TERM_LINKS : buildLoreTermLinks(version, entries);
  const characterMarkdownLinks = version === null ? NO_TERM_LINKS : buildCharacterTermLinks(version, characterLinks);
  const tagline = source.kind === 'builtin' ? t('daoyuanLoreEntry') : source.workshop.document.summary;

  return (
    <>
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__title-row">
            <h1 id="lore-entry-title"><SearchHighlightedText text={view.title} /></h1>
          </div>
          {tagline ? <p>{tagline}</p> : null}
        </div>
        <div className="c-character-detail__meta-badges c-character-detail__hero-badges" aria-label={t('entryProperties')}>
          <Badge variant="secondary">{sourceLabel}</Badge>
          <Badge variant="outline">
            <SearchHighlightedText text={view.category} />
          </Badge>
        </div>
      </div>

      <LoreEntryFacts source={source} className="c-info-grid c-lore-info-grid" />

      <LorePageSeparator />

      <MarkdownSection
        value={view.body}
        characterNames={[]}
        excludeNames={[]}
        characterLinks={characterMarkdownLinks}
        loreLinks={loreLinks}
        excludeLoreTerms={[view.title, ...view.keys]}
        termLinkNavigation="document"
      />

      {source.kind === 'builtin' ? (
        <LoreEntryBottomNavigation
          version={source.version}
          entry={source.entry}
          previousEntry={previousEntry}
          nextEntry={nextEntry}
        />
      ) : null}
    </>
  );
}
