'use client';

import { useMemo, useState } from 'react';
import {
  displayRealmLabel,
  type CharacterRecord,
} from '@/modules/catalog/character/domain';

export function InfoGrid({ character }: { character: CharacterRecord }) {
  const [isAliasExpanded, setIsAliasExpanded] = useState(false);
  const aliases = character.aliases;
  const hasManyAliases = aliases.length > 1 && aliases.join('、').length > 24;

  const displayAliases = useMemo(() => {
    if (!aliases.length) return '未载';
    if (!hasManyAliases || isAliasExpanded) return aliases.join('、');

    let currentLength = 0;
    const visible: string[] = [];
    for (const alias of aliases) {
      if (currentLength + alias.length > 20 && visible.length >= 1) {
        break;
      }
      visible.push(alias);
      currentLength += alias.length + 1;
    }
    if (visible.length === 0 && aliases.length > 0) {
      visible.push(aliases[0]);
    }
    return visible.join('、');
  }, [aliases, hasManyAliases, isAliasExpanded]);

  const rows = [
    { label: '别名', value: aliases, isAlias: true, isGender: false },
    { label: '世界', value: character.world, isAlias: false, isGender: false },
    { label: '宗门/势力', value: character.affiliation || '未载', isAlias: false, isGender: false },
    { label: '境界', value: displayRealmLabel(character.realm, character.realmTier), isAlias: false, isGender: false },
    { label: '性别', value: character.gender, isAlias: false, isGender: true },
  ];
  const aliasCardClassName = hasManyAliases
    ? 'c-info-grid__alias c-info-grid__alias--has-toggle'
    : 'c-info-grid__alias';

  return (
    <dl className="c-info-grid">
      {rows.map(({ label, value, isAlias, isGender }) => (
        <div key={label} className={isAlias ? aliasCardClassName : (isGender ? 'c-info-grid__gender' : undefined)}>
          <dt>{label}</dt>
          <dd>
            {isAlias ? (
              hasManyAliases ? (
                <>
                  <span>{displayAliases}</span>
                  {!isAliasExpanded && <span className="c-info-grid__alias-ellipsis">...</span>}
                  <button
                    type="button"
                    className="c-info-grid__alias-toggle-btn"
                    onClick={() => setIsAliasExpanded(!isAliasExpanded)}
                  >
                    {isAliasExpanded ? '收起' : '展开'}
                  </button>
                </>
              ) : (
                (value as string[]).join('、') || '未载'
              )
            ) : (
              value as string
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
