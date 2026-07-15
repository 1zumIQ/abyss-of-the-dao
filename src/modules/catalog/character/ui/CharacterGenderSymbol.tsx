import type { Gender } from '@/modules/catalog/character/domain';

type DisplayGender = Gender | '双性' | (string & {});

const genderSymbols: Record<string, string> = {
  男: '♂',
  女: '♀',
  未知: '?',
  双性: '⚥',
};

export function characterGenderSymbolFor(gender: DisplayGender): string {
  return genderSymbols[gender] ?? '?';
}

interface CharacterGenderSymbolProps {
  gender: DisplayGender;
  supportsFemalePortrait?: boolean;
  className?: string;
}

export function CharacterGenderSymbol({ gender, supportsFemalePortrait = false, className }: CharacterGenderSymbolProps) {
  const normalizedGender = genderSymbols[gender] ? gender : '未知';
  const showsPortraitVariant = gender === '男' && supportsFemalePortrait;
  const label = showsPortraitVariant
    ? '性别：男，可切换女性画像'
    : `性别：${normalizedGender}`;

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
