'use client';
import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { memo, type ReactNode } from 'react';
import { displayRealmLabel } from '@daoyuan/content/character/domain';
import { CollapsibleText } from './CollapsibleText';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';

/** What the grid shows of a character, in the builtin record's terms whatever its source. */
export type InfoGridCharacter = Readonly<{
  aliases: readonly string[];
  world: string;
  affiliation: string;
  realm?: string;
  realmTier: string;
  gender: string;
}>;

export const InfoGrid = memo(function InfoGrid({
  character,
  children,
}: {
  character: InfoGridCharacter;
  /** Rows after the character's own, as a Workshop character's provenance. */
  children?: ReactNode;
}) {
  const t = useTranslations(messages);
  const aliases = character.aliases;
  const aliasText = aliases.join('、') || t('noInformation');

  const rows = [
    { label: t('aliases'), value: aliasText, isAlias: true, isGender: false },
    { label: t('world'), value: character.world, isAlias: false, isGender: false },
    { label: t('affiliation'), value: character.affiliation || t('unknown'), isAlias: false, isGender: false },
    { label: t('realm'), value: displayRealmLabel(character.realm, character.realmTier), isAlias: false, isGender: false },
    { label: t('gender'), value: character.gender, isAlias: false, isGender: true },
  ];

  return (
    <dl className="c-info-grid">
      {rows.map(({ label, value, isAlias, isGender }) => (
        <div key={label} className={isAlias ? 'c-info-grid__alias' : (isGender ? 'c-info-grid__gender' : undefined)}>
          <dt>{label}</dt>
          <dd>
            {isAlias ? (
              <CollapsibleText key={aliasText} text={aliasText} />
            ) : (
              <SearchHighlightedText text={value} />
            )}
          </dd>
        </div>
      ))}
      {children}
    </dl>
  );
});
