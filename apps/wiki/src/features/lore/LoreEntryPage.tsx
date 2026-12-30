'use client';

import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';
import { useMemo } from 'react';
import { Badge } from '@daoyuan/ui/badge';
import type { CharacterLinkEntry } from '@daoyuan/content/character/domain';
import type { LoreIndexEntry } from '@daoyuan/content/lore/domain';
import { loreTerms } from '@daoyuan/content/terms/domain';
import { LoreEntryBottomNavigation } from '@/features/lore/LoreSearchNavigation';
import { MarkdownSection } from '@/shared/terms/MarkdownSection';
import { WorkshopInfoButton } from '@/shared/workshop/WorkshopInfoButton';
import { WorkshopReleaseSelect } from '@/shared/workshop/WorkshopReleaseSelect';
import { showsNewestRelease, type WorkshopReleaseChoice } from '@/shared/workshop/useWorkshopEntryRelease';
import { workshopEntryShare } from '@/shared/workshop/workshop-entry';
import { ShareButton } from '@daoyuan/sharing/ui';
import { LoreEntryFacts } from './LoreEntryFacts';
import { ReaderSeparator } from '@/shared/shell/ReaderSeparator';
import { useLoreShellNavigation } from './lore-shell-navigation';
import {
  loreEntryTermLinks,
  loreEntryView,
  useLoreSourceLabel,
  type LoreEntrySource,
  type LoreListEntry,
} from './lore-source';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';

type LoreEntryPageProps = {
  /** A builtin entry's version: the entries and characters its body links. */
  entries?: readonly LoreIndexEntry[];
  characterLinks?: readonly CharacterLinkEntry[];
  /** The entry's neighbours in its category of its list. */
  previousEntry?: LoreListEntry | null;
  nextEntry?: LoreListEntry | null;
} & (
  | { source: Extract<LoreEntrySource, { kind: 'builtin' }>; workshopRelease?: never }
  | { source: Extract<LoreEntrySource, { kind: 'workshop' }>; workshopRelease: WorkshopReleaseChoice | null }
);

const NO_ENTRIES: readonly LoreIndexEntry[] = [];
const NO_CHARACTER_LINKS: readonly CharacterLinkEntry[] = [];
const NO_NAMES: readonly string[] = [];

export function LoreEntryPage({
  source,
  entries = NO_ENTRIES,
  characterLinks = NO_CHARACTER_LINKS,
  previousEntry = null,
  nextEntry = null,
  workshopRelease,
}: LoreEntryPageProps) {
  const t = useTranslations(messages);
  const navigateTermHref = useLoreShellNavigation();
  const sourceLabel = useLoreSourceLabel(source);
  const view = useMemo(() => loreEntryView(source), [source]);
  // Stable term inputs let the body reuse its memoized term matcher across renders.
  const termLinks = useMemo(
    () => loreEntryTermLinks(source, { characters: characterLinks, lore: entries }),
    [characterLinks, entries, source],
  );
  const excludeLoreTerms = useMemo(() => loreTerms(view), [view]);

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
          {workshopRelease ? (
            <WorkshopReleaseSelect
              release={workshopRelease}
              className="c-character-modal__version-tag"
              staticClassName="c-character-modal__version-tag--static"
            />
          ) : <Badge variant="secondary">{sourceLabel}</Badge>}
          <Badge variant="outline">
            <SearchHighlightedText text={view.category} />
          </Badge>
          {source.kind === 'workshop' && showsNewestRelease(workshopRelease) ? (
            <ShareButton {...workshopEntryShare(source.workshop)} />
          ) : null}
          {source.kind === 'workshop' ? <WorkshopInfoButton entry={source.workshop} showsDescription={false} /> : null}
        </div>
      </div>

      <LoreEntryFacts source={source} className="c-lore-page__facts" />

      <ReaderSeparator />

      <MarkdownSection
        sourceKind={source.kind}
        value={view.body}
        excludeNames={NO_NAMES}
        characterLinks={termLinks.characters}
        loreLinks={termLinks.lore}
        excludeLoreTerms={excludeLoreTerms}
        termLinkNavigation="document"
        navigateTermHref={navigateTermHref}
      />

      <LoreEntryBottomNavigation source={source} previousEntry={previousEntry} nextEntry={nextEntry} />
    </>
  );
}
