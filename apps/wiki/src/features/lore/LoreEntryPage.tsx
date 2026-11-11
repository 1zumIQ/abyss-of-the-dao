'use client';

import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import type { CharacterLinkEntry } from '@daoyuan/content/character/domain';
import type { LoreIndexEntry } from '@daoyuan/content/lore/domain';
import { LoreEntryBottomNavigation } from '@/features/lore/LoreSearchNavigation';
import { MarkdownSection } from '@/shared/terms/MarkdownSection';
import { LoreEntryFacts } from './LoreEntryFacts';
import { LorePageSeparator } from "./LorePageSeparator";
import {
  loreEntryTermLinks,
  loreEntryView,
  useLoreSourceLabel,
  type LoreEntrySource,
  type LoreListEntry,
} from './lore-source';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';

type LoreEntryPageProps = {
  source: LoreEntrySource;
  /** A builtin entry's version: the entries and characters its body links. */
  entries?: readonly LoreIndexEntry[];
  characterLinks?: readonly CharacterLinkEntry[];
  /** The entry's neighbours in its category of its list. */
  previousEntry?: LoreListEntry | null;
  nextEntry?: LoreListEntry | null;
};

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
  const termLinks = loreEntryTermLinks(source, { characters: characterLinks, lore: entries });

  return (
    <>
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__title-row">
            <h1 id="lore-entry-title"><SearchHighlightedText text={view.title} /></h1>
          </div>
          {/* A Workshop entry's summary is a fact of its grid. */}
          {source.kind === 'builtin' ? <p>{t('daoyuanLoreEntry')}</p> : null}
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
        characterLinks={termLinks.characters}
        loreLinks={termLinks.lore}
        excludeLoreTerms={[view.title, ...view.keys]}
        termLinkNavigation="document"
      />

      <LoreEntryBottomNavigation source={source} previousEntry={previousEntry} nextEntry={nextEntry} />
    </>
  );
}
