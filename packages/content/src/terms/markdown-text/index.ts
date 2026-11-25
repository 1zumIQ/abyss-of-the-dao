import type { Root } from 'mdast';
import * as remarkGfmModule from 'remark-gfm';
import * as remarkParseModule from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import { prepareTemplateMarkdown } from '@daoyuan/content/template-markdown';
import { characterPath } from '@daoyuan/content/character/routes';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import type { CharacterTermLinkSource, LoreTermLinkSource } from '@daoyuan/content/terms/domain';
import type { VersionKey } from '@daoyuan/content/versioning';

function dedentCatalogBody(text: string): string {
  let minIndent = Infinity;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const indent = line.match(/^[ \t\u00a0\u3000]*/u)![0].length;
    if (indent === 0) return text;
    minIndent = Math.min(minIndent, indent);
  }
  return Number.isFinite(minIndent)
    ? text.replace(new RegExp(`^[ \\t\\u00a0\\u3000]{${minIndent}}`, 'gm'), '')
    : text;
}

function normalizeTypography(text: string): string {
  return text
    .replace(/[\u00a0\u3000]/gu, ' ')
    .replace(/\*\*([^\n*]*[^\s\n*]+[^\n*]*)\*\*([\u4e00-\u9fa5a-zA-Z0-9])/g, '**$1** $2');
}

function normalizeCatalogProse(text: string): string {
  let normalized = normalizeTypography(text);
  if (normalized !== text) {
    const parts: string[] = [];
    let cursor = 0;
    visit(catalogMarkdown.parse(text), ['code', 'inlineCode'], ({ position }) => {
      const start = position?.start.offset;
      const end = position?.end.offset;
      if (start === undefined || end === undefined) return;
      parts.push(normalizeTypography(text.slice(cursor, start)), text.slice(start, end));
      cursor = end;
    });
    if (parts.length) normalized = parts.join('') + normalizeTypography(text.slice(cursor));
  }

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

/**
 * Share the same prepared body between the renderer and its server-side term prefilter.
 * Normalize catalog prose after protecting authored template expressions from typography changes.
 */
export function prepareCatalogMarkdown(body: string) {
  const template = prepareTemplateMarkdown(dedentCatalogBody(body));
  return { ...template, source: normalizeCatalogProse(template.source) };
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
  const template = prepareCatalogMarkdown(body);
  const parsed = catalogMarkdown.parse(template.source);
  const tree = template.remarkPlugins.length
    ? catalogMarkdown().use(template.remarkPlugins).runSync(parsed) as Root
    : parsed;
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
