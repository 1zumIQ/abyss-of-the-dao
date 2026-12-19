import { normalizeSearchQuery } from '@daoyuan/search/query';

const PINYIN_TONE_VOWELS: Readonly<Record<string, string>> = Object.freeze({
  ā: 'a',
  á: 'a',
  ǎ: 'a',
  à: 'a',
  ē: 'e',
  é: 'e',
  ě: 'e',
  è: 'e',
  ī: 'i',
  í: 'i',
  ǐ: 'i',
  ì: 'i',
  ō: 'o',
  ó: 'o',
  ǒ: 'o',
  ò: 'o',
  ū: 'u',
  ú: 'u',
  ǔ: 'u',
  ù: 'u',
  ǖ: 'v',
  ǘ: 'v',
  ǚ: 'v',
  ǜ: 'v',
  ü: 'v',
});

export type DerivedPinyinQuery = Readonly<{
  compact: string;
  useInitials: boolean;
}>;

export function derivePinyinQuery(query: string): DerivedPinyinQuery | null {
  const normalized = normalizeSearchQuery(query).replaceAll('u:', 'v');
  const syllables = Array.from(normalized, letter => PINYIN_TONE_VOWELS[letter] ?? letter)
    .join('').split(/['’ ]/u);
  // A separator follows a letter or its tone number and precedes the next letter.
  for (const [index, part] of syllables.entries()) {
    if (!/^[a-z1-5]+$/u.test(part)) return null;
    if (index > 0 && !/^[a-z]/u.test(part)) return null;
    if (index < syllables.length - 1 && !/[a-z][1-5]?$/u.test(part)) return null;
  }
  const compact = syllables.join('').replaceAll(/[1-5]/gu, '');
  if (!compact) return null;
  return {
    compact,
    useInitials: compact.length >= 2,
  };
}
