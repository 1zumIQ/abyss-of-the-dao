'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { WIKI_CHARACTER_FACET_FIELDS } from '@daoyuan/content/wiki-dataset/character-facets';
import { distinctWikiEntryKeywords } from '@daoyuan/content/wiki-dataset/presentation';
import { CollapsibleText } from '@/shared/character/CollapsibleText';
import { InfoGrid } from '@/shared/character/InfoGrid';
import { messages as characterMessages } from '@/shared/character/messages';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';
import { WorkshopProvenanceFacts } from '@/shared/workshop/WorkshopProvenanceFacts';
import { WorkshopSummaryFact } from '@/shared/workshop/WorkshopSummaryFact';

import { messages } from '../messages';
import type { CharacterEntry } from './character-entry';

/**
 * The character's facts grid: a builtin record's facts, or a Workshop
 * character's in the same grid.
 */
export function CharacterEntryFacts({
  entry,
  openLinksInNewTab,
}: {
  entry: CharacterEntry;
  openLinksInNewTab?: boolean;
}) {
  return entry.kind === 'builtin'
    ? <InfoGrid character={entry.character} />
    : <WorkshopCharacterFacts workshop={entry.workshop} openLinksInNewTab={openLinksInNewTab} />;
}

/**
 * Aliases as the builtin grid shows them, then the summary in the same
 * full-width row, keywords that say more than the title and aliases, the facets the character names in facet order under the
 * builtin labels, its extras under their own names, then its provenance. An
 * unknown facet is left out.
 */
function WorkshopCharacterFacts({
  workshop,
  openLinksInNewTab,
}: {
  workshop: WorkshopEntryView<'character'>;
  openLinksInNewTab?: boolean;
}) {
  const t = useTranslations(characterMessages);
  const tModal = useTranslations(messages);
  const { document } = workshop;
  const aliasText = document.aliases.join('、') || t('noInformation');
  const keywords = distinctWikiEntryKeywords(document);
  const facets = WIKI_CHARACTER_FACET_FIELDS.flatMap((field) => {
    const value = document.facets[field];
    return value === undefined ? [] : [{ field, value }];
  });
  return (
    <dl className="c-info-grid">
      <div className="c-info-grid__alias">
        <dt>{t('aliases')}</dt>
        <dd><CollapsibleText key={aliasText} text={aliasText} /></dd>
      </div>
      <WorkshopSummaryFact summary={document.summary} />
      {keywords.length > 0 ? (
        <div>
          <dt>{tModal('keywords')}</dt>
          <dd><SearchHighlightedText text={keywords.join('、')} /></dd>
        </div>
      ) : null}
      {facets.map(({ field, value }) => (
        <div key={field} className={field === 'gender' ? 'c-info-grid__gender' : undefined}>
          <dt>{t(field)}</dt>
          <dd><SearchHighlightedText text={value} /></dd>
        </div>
      ))}
      {Object.entries(document.extras ?? {}).map(([label, value]) => (
        <div key={`extra:${label}`}>
          <dt>{label}</dt>
          <dd><SearchHighlightedText text={value} /></dd>
        </div>
      ))}
      <WorkshopProvenanceFacts entry={workshop} openInNewTab={openLinksInNewTab} />
    </dl>
  );
}
