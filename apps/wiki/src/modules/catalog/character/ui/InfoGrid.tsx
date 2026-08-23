'use client';

import { memo } from 'react';
import {
  displayRealmLabel,
  type CharacterRecord,
} from '@daoyuan/catalog/character/domain';
import { CollapsibleText } from './CollapsibleText';
import { SearchHighlightedText } from '@/shared/ui/SearchHighlight';

export const InfoGrid = memo(function InfoGrid({ character }: { character: CharacterRecord }) {
  const aliases = character.aliases;
  const aliasText = aliases.join('、') || '暂无资料';

  const rows = [
    { label: '别名', value: aliases, isAlias: true, isGender: false },
    { label: '世界', value: character.world, isAlias: false, isGender: false },
    { label: '宗门/势力', value: character.affiliation || '未知', isAlias: false, isGender: false },
    { label: '境界', value: displayRealmLabel(character.realm, character.realmTier), isAlias: false, isGender: false },
    { label: '性别', value: character.gender, isAlias: false, isGender: true },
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
              <SearchHighlightedText text={value as string} />
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
});
