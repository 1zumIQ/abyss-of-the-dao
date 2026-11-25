import type { Root } from 'mdast';
import * as remarkGfmModule from 'remark-gfm';
import * as remarkParseModule from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import { characterPath } from '@daoyuan/content/character/routes';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import type { CharacterTermLinkSource, LoreTermLinkSource } from '@daoyuan/content/terms/domain';
import type { VersionKey } from '@daoyuan/content/versioning';

/**
 * The Markdown a catalog body renders: spaces and indentation normalized, and
 * bold text set apart from the word after it.
 */
export function normalizeMarkdown(text: string): string {
  if (!text) return text;

  let normalized = text.replace(/[\u00A0\u3000]/g, ' ');
  let minIndent = Infinity;
  for (const line of normalized.split('\n')) {
    if (line.trim().length === 0) continue;
    const match = line.match(/^([ \t]*)/);
    if (match) {
      const indentLength = match[1].length;
      if (indentLength < minIndent) {
        minIndent = indentLength;
      }
    }
  }

  if (minIndent > 0 && minIndent !== Infinity) {
    const indentRegex = new RegExp(`^[ \\t]{${minIndent}}`, 'gm');
    normalized = normalized.replace(indentRegex, '');
  }

  normalized = normalized.replace(/\*\*([^\n*]*[^\s\n*]+[^\n*]*)\*\*([\u4e00-\u9fa5a-zA-Z0-9])/g, '**$1** $2');

  // Some catalog lists use a zero-width space on an otherwise blank line.
  // Normalize those lines only in prose so code samples keep their contents.
  if (!normalized.includes('\u200b')) return normalized;
  const lines = normalized.split('\n');
  const spacerLine = /^[ \t]*\u200b[ \t\u200b]*\r?$/u;
  if (!lines.some((line) => spacerLine.test(line))) return normalized;
  visit(catalogMarkdown.parse(normalized), 'text', ({ value, position }) => {
    if (!position || !value.includes('\u200b')) return;
    for (let index = position.start.line - 1; index < position.end.line; index++) {
      if (spacerLine.test(lines[index]!)) lines[index] = '';
    }
  });
  return lines.join('\n');
}

function unwrapDefault<Value>(value: unknown): Value {
  let current = value;
  while (current && typeof current === 'object' && 'default' in current) {
    const next = (current as { default: unknown }).default;
    if (next === current) break;
    current = next;
  }
  return current as Value;
}

const remarkParse = unwrapDefault<typeof remarkParseModule.default>(remarkParseModule.default ?? remarkParseModule);
const remarkGfm = unwrapDefault<typeof remarkGfmModule.default>(remarkGfmModule.default ?? remarkGfmModule);
const catalogMarkdown = unified().use(remarkParse).use(remarkGfm);

/** The body's texts the section's term matcher reads, parsed as the section parses its normalized Markdown. */
function linkableBodyText(body: string): string {
  const tree = catalogMarkdown.parse(normalizeMarkdown(body)) as Root;
  const texts: string[] = [];
  // The matcher reads every text but one whose parent is a link.
  visit(tree, 'text', (node, _index, parent) => {
    if (parent?.type !== 'link') texts.push(node.value);
  });
  // No term holds a NUL, so no term matches across two texts.
  return texts.join('\0');
}

/** The sources one of whose terms occurs in the text, with every other source sharing a kept source's page. */
function sourcesWithTermsIn<Source>(
  text: string,
  sources: readonly Source[],
  termsOf: (source: Source) => readonly string[],
  pageOf: (source: Source) => string,
): Source[] {
  const pages = new Set<string>();
  for (const source of sources) {
    if (termsOf(source).some((term) => {
      const trimmed = term.trim();
      return trimmed !== '' && text.includes(trimmed);
    })) pages.add(pageOf(source));
  }
  return sources.filter((source) => pages.has(pageOf(source)));
}

/**
 * Which of a version's characters and Lore entries a Markdown body can link,
 * so a server render hands the body's page only those instead of the whole
 * version. A body links a term only inside one Markdown text node not directly
 * in a link, the text the section's term matcher reads, so an entry none of whose
 * terms occurs in such a text can never be linked from the body. Every entry
 * with a term that does occur stays, so each link resolves to the same target
 * and an ambiguous term still offers the same alternatives.
 */
export function versionTermLinkSourcesInBody<
  Character extends CharacterTermLinkSource,
  Lore extends LoreTermLinkSource,
>(
  version: VersionKey,
  body: string,
  sources: Readonly<{ characters: readonly Character[]; lore: readonly Lore[] }>,
): { characters: Character[]; lore: Lore[] } {
  const text = linkableBodyText(body);
  return {
    characters: sourcesWithTermsIn(
      text,
      sources.characters,
      (character) => [character.name, ...character.aliases],
      (character) => characterPath(version, character.name),
    ),
    lore: sourcesWithTermsIn(
      text,
      sources.lore,
      (entry) => [entry.title, ...entry.keys],
      (entry) => loreEntryPath(version, entry),
    ),
  };
}
