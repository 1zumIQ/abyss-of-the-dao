'use client';

import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';
import { useMemo } from 'react';
import { Badge } from '@daoyuan/ui/badge';
import type { CharacterLinkEntry } from '@daoyuan/content/character/domain';
import type { LoreIndexEntry } from '@daoyuan/content/lore/domain';
import { LoreEntryBottomNavigation } from '@/features/lore/LoreSearchNavigation';
import { MarkdownSection } from '@/shared/terms/MarkdownSection';
import { WorkshopInfoButton } from '@/shared/workshop/WorkshopInfoButton';
import { WorkshopReleaseSelect } from '@/shared/workshop/WorkshopReleaseSelect';
import { useWorkshopEntryRelease, type WorkshopReleaseChoice } from '@/shared/workshop/useWorkshopEntryRelease';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';
import { LoreEntryFacts } from './LoreEntryFacts';
import { LorePageSeparator } from "./LorePageSeparator";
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
  source: LoreEntrySource;
  /** A builtin entry's version: the entries and characters its body links. */
  entries?: readonly LoreIndexEntry[];
  characterLinks?: readonly CharacterLinkEntry[];
  /** The entry's neighbours in its category of its list. */
  previousEntry?: LoreListEntry | null;
  nextEntry?: LoreListEntry | null;
};

export function LoreEntryPage(props: LoreEntryPageProps) {
  return props.source.kind === 'workshop'
    ? <WorkshopLoreEntryPage {...props} workshop={props.source.workshop} />
    : <LoreEntryPageContent {...props} />;
}

/** The page over the release of a Workshop Lore entry that its release switch shows. */
function WorkshopLoreEntryPage({
  workshop,
  ...props
}: LoreEntryPageProps & { workshop: WorkshopEntryView<'lore'> }) {
  const { view, release } = useWorkshopEntryRelease(workshop);
  return <LoreEntryPageContent {...props} source={{ kind: 'workshop', workshop: view }} workshopRelease={release} />;
}

const NO_ENTRIES: readonly LoreIndexEntry[] = [];
const NO_CHARACTER_LINKS: readonly CharacterLinkEntry[] = [];
const NO_NAMES: readonly string[] = [];

function LoreEntryPageContent({
  source,
  entries = NO_ENTRIES,
  characterLinks = NO_CHARACTER_LINKS,
  previousEntry = null,
  nextEntry = null,
  workshopRelease,
}: LoreEntryPageProps & {
  /** The release switch of a Workshop entry, which stands for its source badge. */
  workshopRelease?: WorkshopReleaseChoice | null;
}) {
  const t = useTranslations(messages);
  const navigateTermHref = useLoreShellNavigation();
  const sourceLabel = useLoreSourceLabel(source);
  const view = useMemo(() => loreEntryView(source), [source]);
  // Stable term inputs let the body reuse its memoized term matcher across renders.
  const termLinks = useMemo(
    () => loreEntryTermLinks(source, { characters: characterLinks, lore: entries }),
    [characterLinks, entries, source],
  );
  const excludeLoreTerms = useMemo(() => [view.title, ...view.keys], [view.keys, view.title]);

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
          {source.kind === 'workshop' ? <WorkshopInfoButton entry={source.workshop} /> : null}
        </div>
      </div>

      <LoreEntryFacts source={source} className="c-info-grid c-lore-info-grid" />

      <LorePageSeparator />

      <MarkdownSection
        value={view.body}
        characterNames={NO_NAMES}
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
