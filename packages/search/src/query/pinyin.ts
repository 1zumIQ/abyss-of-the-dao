import { normalizeSearchQuery } from '@daoyuan/search/query';

const PINYIN_TONE_VOWELS = Object.freeze({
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
} satisfies Readonly<Record<string, string>>);

const PINYIN_INPUT = /^[a-züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜv:'’ 1-5]+$/u;
const LATIN_PINYIN_LETTER = /[a-züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜv]/u;

export type DerivedPinyinQuery = Readonly<{
  compact: string;
  useInitials: boolean;
}>;

function separatorsAreBetweenLetters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (character !== ' ' && character !== '\'' && character !== '’') continue;
    if (
      index === 0
      || index === value.length - 1
      || !LATIN_PINYIN_LETTER.test(value[index - 1])
      || !LATIN_PINYIN_LETTER.test(value[index + 1])
    ) {
      return false;
    }
  }
  return true;
}

export function derivePinyinQuery(query: string): DerivedPinyinQuery | null {
  const normalized = normalizeSearchQuery(query).replaceAll('’', '\'');
  if (
    normalized === ''
    || !PINYIN_INPUT.test(normalized)
    || !separatorsAreBetweenLetters(normalized)
    || /:(?!$)/u.test(normalized.replaceAll('u:', ''))
  ) {
    return null;
  }

  const compact = normalized
    .replaceAll('u:', 'v')
    .replace(
      /[üāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/gu,
      (character) => PINYIN_TONE_VOWELS[
        character as keyof typeof PINYIN_TONE_VOWELS
      ],
    )
    .replaceAll(/[1-5' ]/gu, '');

  if (!/^[a-z]+$/u.test(compact)) return null;
  return {
    compact,
    useInitials: compact.length >= 2,
  };
}
