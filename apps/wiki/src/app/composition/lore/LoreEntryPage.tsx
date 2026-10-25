'use client';

import { messages } from '@/app/composition/lore/messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import type { CharacterLinkEntry } from '@daoyuan/content/character/domain';
import type { LoreIndexEntry, LoreRecord } from '@daoyuan/content/lore/domain';
import { buildCharacterTermLinks, buildLoreTermLinks } from '@daoyuan/content/terms/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import { VERSION_LABELS } from '@daoyuan/content/versioning';
import { LoreEntryBottomNavigation } from '@/modules/catalog/lore/ui/LoreSearchNavigation';
import { MarkdownSection } from '@daoyuan/wiki-ui/terms';
import { LorePageSeparator } from './LorePageSeparator';
import { SearchHighlightedText } from '@daoyuan/wiki-ui/search/SearchHighlight';

type LoreEntryPageProps = {
  version: VersionKey;
  entries: LoreIndexEntry[];
  characterLinks: CharacterLinkEntry[];
  entry: LoreRecord;
  previousEntry: LoreIndexEntry | null;
  nextEntry: LoreIndexEntry | null;
};

export function LoreEntryPage({
  version,
  entries,
  characterLinks,
  entry,
  previousEntry,
  nextEntry,
}: LoreEntryPageProps) {
  const t = useTranslations(messages);
  const loreLinks = buildLoreTermLinks(version, entries);
  const characterMarkdownLinks = buildCharacterTermLinks(version, characterLinks);

  return (
    <>
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__title-row">
            <h1 id="lore-entry-title"><SearchHighlightedText text={entry.title} /></h1>
          </div>
          <p>{t('daoyuanLoreEntry')}</p>
        </div>
        <div className="c-character-detail__meta-badges c-character-detail__hero-badges" aria-label={t('entryProperties')}>
          <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
          <Badge variant="outline">
            <SearchHighlightedText text={entry.category} />
          </Badge>
        </div>
      </div>

      <dl className="c-info-grid c-lore-info-grid">
        <div>
          <dt>{t('entryId')}</dt>
          <dd>#{entry.id}</dd>
        </div>
        <div className="c-info-grid__alias">
          <dt>{t('keywords')}</dt>
          <dd>
            <SearchHighlightedText text={entry.keys.length ? entry.keys.join('、') : t('noInformation')} />
          </dd>
        </div>
      </dl>

      <LorePageSeparator />

      <MarkdownSection
        value={entry.rawText}
        characterNames={[]}
        excludeNames={[]}
        characterLinks={characterMarkdownLinks}
        loreLinks={loreLinks}
        excludeLoreTerms={[entry.title, ...entry.keys]}
        termLinkNavigation="document"
      />

      <LoreEntryBottomNavigation
        version={version}
        entry={entry}
        previousEntry={previousEntry}
        nextEntry={nextEntry}
      />
    </>
  );
}
