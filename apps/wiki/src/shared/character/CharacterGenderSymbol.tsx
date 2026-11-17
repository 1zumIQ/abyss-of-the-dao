'use client';

import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';
import type { Gender } from '@daoyuan/content/character/domain/contracts';

type DisplayGender = Gender | '双性' | (string & {});

const genderSymbols: Record<string, string> = {
  男: '♂',
  女: '♀',
  未知: '?',
  双性: '⚥',
};

function characterGenderSymbolFor(gender: DisplayGender): string {
  return genderSymbols[gender] ?? '?';
}

interface CharacterGenderSymbolProps {
  gender: DisplayGender;
  supportsFemalePortrait?: boolean;
  className?: string;
}

export function CharacterGenderSymbol({ gender, supportsFemalePortrait = false, className }: CharacterGenderSymbolProps) {
  const t = useTranslations(messages);
  const genderLabels: Record<string, 'male' | 'female' | 'intersex' | 'unknown'> = {
    男: 'male', 女: 'female', 双性: 'intersex', 未知: 'unknown',
  };
  const normalizedGender = t(genderLabels[gender] ?? 'unknown');
  const showsPortraitVariant = gender === '男' && supportsFemalePortrait;
  const label = showsPortraitVariant
    ? t('malePortraitVariant')
    : t('genderValue', { p0: normalizedGender });

  return (
    <span
      className={cn(
        'c-character-gender-symbol',
        showsPortraitVariant ? 'c-character-gender-symbol--portrait-variant' : undefined,
        className,
      )}
      aria-label={label}
      title={label}
    >
      <span className="c-character-gender-symbol__main">
        {characterGenderSymbolFor(gender)}
      </span>
      {showsPortraitVariant ? (
        <span className="c-character-gender-symbol__portrait-mark" aria-hidden="true">
          ♀
        </span>
      ) : null}
    </span>
  );
}

function cn(...values: Array<string | undefined>): string {
  return values.filter(Boolean).join(' ');
}
