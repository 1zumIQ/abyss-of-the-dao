import {
  type CatalogSearchDocument,
} from '@daoyuan/search/contracts';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import { pinyin } from 'pinyin-pro';

/**
 * The projection of one content record into a search document: normalized
 * text plus the pinyin fields the tokenizer fingerprint names. Every index
 * builder uses it, so builtin and Workshop documents match the same queries.
 * A caller that customizes pinyin-pro's dictionary does so around its calls.
 */

function stableUnique(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const normalized = normalizeSearchQuery(value);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

const pinyinOptions = Object.freeze({
  toneType: 'none',
  v: true,
  nonZh: 'removed',
  toneSandhi: false,
  segmentit: 1,
} as const);

function compactPinyin(value: string, pattern: 'pinyin' | 'first'): string {
  return pinyin(value, {
    ...pinyinOptions,
    pattern,
    separator: '',
  }).replaceAll(/[^a-z]/gu, '');
}

export type SearchDocumentSource = Readonly<{
  key: string;
  title: string;
  aliases: readonly string[];
  keywords: readonly string[];
  content: string;
}>;

export function projectSearchDocument(input: SearchDocumentSource): CatalogSearchDocument {
  const title = normalizeSearchQuery(input.title);
  const aliases = stableUnique(input.aliases);
  const keywords = stableUnique(input.keywords);
  const pinyinValues = stableUnique([title, ...aliases, ...keywords])
    .map((value) => compactPinyin(value, 'pinyin'))
    .filter(Boolean);

  return {
    key: input.key,
    title,
    aliases,
    keywords,
    content: normalizeSearchQuery(input.content),
    pinyin: [...new Set(pinyinValues)],
    pinyinInitials: compactPinyin(title, 'first'),
  };
}
