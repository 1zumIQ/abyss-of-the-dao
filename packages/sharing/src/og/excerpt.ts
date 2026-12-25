import 'server-only';

import { normalizeTypography } from '@daoyuan/content/terms/markdown-text/typography';

/** A shared passage with the text its own paragraph has around it. */
export type Excerpt = Readonly<{ before: string; selected: string; after: string }>;

/** The words of a Markdown line as a page shows them. */
function plainLine(line: string): string {
  return normalizeTypography(line)
    .replace(/^\s*(?:#{1,6}\s+|>\s*|(?:[-*+]|\d+[.)])\s+)*/u, '')
    .replace(/!\[[^\]]*\]\([^)]+\)/gu, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
    .replace(/\*\*|__|`/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** A page and a Markdown body space the same words differently, so passages compare without spaces. */
function withoutSpaces(text: string): string {
  return text.replace(/\s+/gu, '');
}

/** The offset in `text` after its first `count` characters that are not spaces. */
function offsetPast(text: string, count: number): number {
  let seen = 0;
  for (let offset = 0; offset < text.length; offset += 1) {
    if (/\s/u.test(text[offset]!)) continue;
    if (seen === count) return offset;
    seen += 1;
  }
  return text.length;
}

function fragmentText(fragment: string): string {
  return fragment.split('\n').map(plainLine).filter(Boolean).join(' ');
}

/** A fragment alone, as the sharer's own record of a text that is not at hand. */
export function standaloneExcerpt(fragment: string): Excerpt {
  return { before: '', selected: fragmentText(fragment), after: '' };
}

/**
 * Places a shared fragment inside the paragraphs it begins and ends in; null
 * once the source no longer has it, because no other passage may stand for it.
 */
export function excerptOf(source: string, fragment: string): Excerpt | null {
  const selected = fragmentText(fragment);
  const text = source.split(/\r\n?|\n/u).map(plainLine).filter(Boolean).join('\n');
  const start = withoutSpaces(text).indexOf(withoutSpaces(selected));
  if (selected === '' || start === -1) return null;
  const from = offsetPast(text, start);
  const to = offsetPast(text, start + withoutSpaces(selected).length);
  const paragraphStart = from === 0 ? 0 : text.lastIndexOf('\n', from - 1) + 1;
  const lineEnd = text.indexOf('\n', to);
  // A fragment that ends its paragraph has nothing after it: `to` is then the next one's start.
  const endsParagraph = text.slice(from, to).endsWith('\n');
  return {
    before: text.slice(paragraphStart, from).trim(),
    selected,
    after: endsParagraph ? '' : text.slice(to, lineEnd === -1 ? undefined : lineEnd).replace(/^[\s，。、；：？！,.!?;:]+/u, '').trim(),
  };
}
