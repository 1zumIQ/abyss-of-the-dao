import type { PhrasingContent, Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { SKIP, visit } from 'unist-util-visit';
import { prepareTemplateMarkdown } from '@daoyuan/content/template-markdown';
import { characterPath } from '@daoyuan/content/character/routes';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import {
  characterTerms,
  loreTerms,
  type CharacterTermLinkSource,
  type LoreTermLinkSource,
  type ResolvedTermMatch,
  type TermResolutionCandidate,
} from '@daoyuan/content/terms/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import { dedentCatalogBody, normalizeTypography } from './typography';

const catalogMarkdown = unified().use(remarkParse).use(remarkGfm);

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

type PreparedCatalogMarkdown = Readonly<ReturnType<typeof prepareTemplateMarkdown>>;

/** Bodies prepared most recently; a server render prepares one body for its term prefilter and its renderer. */
const PREPARED_BODY_LIMIT = 8;
const preparedBodies = new Map<string, PreparedCatalogMarkdown>();

/**
 * Share the same prepared body between the renderer and its server-side term prefilter.
 * Normalize catalog prose after protecting authored template expressions from typography changes.
 */
export function prepareCatalogMarkdown(body: string): PreparedCatalogMarkdown {
  const cached = preparedBodies.get(body);
  if (cached) return cached;

  const template = prepareTemplateMarkdown(dedentCatalogBody(body));
  const prepared: PreparedCatalogMarkdown = Object.freeze({
    source: normalizeCatalogProse(template.source),
    remarkPlugins: Object.freeze([...template.remarkPlugins]) as PreparedCatalogMarkdown['remarkPlugins'],
  });
  preparedBodies.set(body, prepared);
  if (preparedBodies.size > PREPARED_BODY_LIMIT) {
    const oldest = preparedBodies.keys().next();
    if (!oldest.done) preparedBodies.delete(oldest.value);
  }
  return prepared;
}

/**
 * A body as Markdown source for readers that take it as text, normalized as
 * `prepareCatalogMarkdown` normalizes it but with its templates left in place.
 */
export function normalizeCatalogMarkdown(body: string): string {
  return normalizeCatalogProse(dedentCatalogBody(body));
}

/** Turns each term the matcher finds in the document's text into a link. Text in an author's link keeps that link. */
export function linkResolvedTerms<Candidate extends TermResolutionCandidate>(
  tree: Root,
  findMatches: (text: string) => readonly ResolvedTermMatch<Candidate>[],
  urlOf: (match: ResolvedTermMatch<Candidate>) => string,
): void {
  visit(tree, (node, index, parent) => {
    if (node.type === 'link' || node.type === 'linkReference') return SKIP;
    if (node.type !== 'text' || !parent || index == null) return;
    const matches = findMatches(node.value);
    if (matches.length === 0) return;

    const parts: PhrasingContent[] = [];
    let lastIndex = 0;
    for (const match of matches) {
      if (match.start > lastIndex) parts.push({ type: 'text', value: node.value.slice(lastIndex, match.start) });
      parts.push({ type: 'link', url: urlOf(match), children: [{ type: 'text', value: match.text }] });
      lastIndex = match.end;
    }
    if (lastIndex < node.value.length) parts.push({ type: 'text', value: node.value.slice(lastIndex) });

    parent.children.splice(index, 1, ...parts);
    return [SKIP, index + parts.length];
  });
}

const linkableText = new WeakMap<PreparedCatalogMarkdown, string>();

/** The body's texts the section's term matcher reads, parsed as the section parses its normalized Markdown. */
function linkableBodyText(body: string): string {
  const template = prepareCatalogMarkdown(body);
  const cached = linkableText.get(template);
  if (cached !== undefined) return cached;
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
  const text = texts.join('\0');
  linkableText.set(template, text);
  return text;
}

/** One UTF-16 code unit of a term prefix; `sourceIndexes` lists the sources holding the complete term. */
type SourceTermNode = {
  children: Map<number, SourceTermNode> | undefined;
  sourceIndexes: number[] | undefined;
};

type SourceTermTrie = Map<number, SourceTermNode>;

function sourceTermTrie<Source>(
  sources: readonly Source[],
  termsOf: (source: Source) => readonly string[],
): SourceTermTrie {
  const trie: SourceTermTrie = new Map();
  sources.forEach((source, sourceIndex) => {
    for (const term of termsOf(source)) {
      const trimmed = term.trim();
      if (trimmed === '') continue;
      let children = trie;
      let node: SourceTermNode | undefined;
      for (let index = 0; index < trimmed.length; index += 1) {
        const code = trimmed.charCodeAt(index);
        node = children.get(code);
        if (!node) {
          node = { children: undefined, sourceIndexes: undefined };
          children.set(code, node);
        }
        if (index < trimmed.length - 1) {
          node.children ??= new Map();
          children = node.children;
        }
      }
      const sourceIndexes = node!.sourceIndexes ??= [];
      if (sourceIndexes[sourceIndexes.length - 1] !== sourceIndex) sourceIndexes.push(sourceIndex);
    }
  });
  return trie;
}

/** Whether each source has a term occurring in the text, found in one scan of the text. */
function sourcesMatchedIn(text: string, trie: SourceTermTrie, firstCodes: Uint8Array): Set<number> {
  const matched = new Set<number>();
  const seen = new Set<SourceTermNode>();
  for (let position = 0; position < text.length; position += 1) {
    const first = text.charCodeAt(position);
    if (!firstCodes[first]) continue;
    let node = trie.get(first);
    let cursor = position;
    while (node) {
      cursor += 1;
      if (node.sourceIndexes && !seen.has(node)) {
        seen.add(node);
        for (const sourceIndex of node.sourceIndexes) matched.add(sourceIndex);
      }
      if (!node.children || cursor >= text.length) break;
      node = node.children.get(text.charCodeAt(cursor));
    }
  }
  return matched;
}

type CatalogSource = CharacterTermLinkSource | LoreTermLinkSource;
type CompiledSources = {
  trie: SourceTermTrie;
  firstCodes: Uint8Array;
  snapshots?: CatalogSource[];
  pages?: { version: VersionKey; paths: string[]; groups: Map<string, number[]> };
};

const characterTries = new WeakMap<readonly CharacterTermLinkSource[], CompiledSources>();
const loreTries = new WeakMap<readonly LoreTermLinkSource[], CompiledSources>();

function sameTerms(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function catalogUnchanged<Source>(sources: readonly Source[], snapshots: readonly CatalogSource[],
  unchanged: (old: CatalogSource, source: Source) => boolean): boolean {
  if (snapshots.length !== sources.length) return false;
  for (let i = 0; i < sources.length; i++) {
    const old = snapshots[i];
    const source = sources[i];
    if (old === undefined ? source !== undefined : source === undefined || !unchanged(old, source)) return false;
  }
  return true;
}

// Frozen accessors may still compute a different value on each read.
function frozenDataArray(value: readonly unknown[]): boolean {
  if (!Object.isFrozen(value)) return false;
  for (let i = 0; i < value.length; i++) {
    const item = Object.getOwnPropertyDescriptor(value, i);
    if (!item || !('value' in item)) return false;
  }
  return true;
}

function immutableSource(source: CatalogSource, snapshot: CatalogSource): boolean {
  if (!Object.isFrozen(source)) return false;
  for (const key of Object.keys(snapshot)) {
    const field = Object.getOwnPropertyDescriptor(source, key);
    if (!field || !('value' in field) || (Array.isArray(field.value) && !frozenDataArray(field.value))) return false;
  }
  return true;
}

/** Share the trie across bodies. Mutable catalog arrays may be edited or reordered in place. */
function sourcesWithTermsIn<Source extends CatalogSource>(
  text: string, version: VersionKey, sources: readonly Source[],
  cache: WeakMap<readonly Source[], CompiledSources>,
  termsOf: (source: Source) => readonly string[],
  pageOf: (source: Source) => string,
  snapshot: (source: Source) => CatalogSource,
  unchanged: (old: CatalogSource, source: Source) => boolean,
): Source[] {
  let compiled = cache.get(sources);
  if (!compiled || (compiled.snapshots && !catalogUnchanged(sources, compiled.snapshots, unchanged))) {
    const trie = sourceTermTrie(sources, termsOf);
    const firstCodes = new Uint8Array(65536);
    for (const code of trie.keys()) firstCodes[code] = 1;
    const snapshots = sources.map(snapshot);
    const immutable = frozenDataArray(sources) && sources.every((source, i) => immutableSource(source, snapshots[i]!));
    compiled = { trie, firstCodes, snapshots: immutable ? undefined : snapshots };
    cache.set(sources, compiled);
  }
  const matched = sourcesMatchedIn(text, compiled.trie, compiled.firstCodes);
  if (!matched.size) return [];
  if (compiled.pages?.version !== version) {
    const paths = sources.map(pageOf);
    const groups = new Map<string, number[]>();
    paths.forEach((path, i) => {
      const group = groups.get(path);
      if (group) group.push(i);
      else groups.set(path, [i]);
    });
    compiled.pages = { version, paths, groups };
  }
  const { paths, groups } = compiled.pages;
  const pages = new Set<string>();
  for (const i of matched) pages.add(paths[i]!);
  const indices: number[] = [];
  for (const page of pages) for (const i of groups.get(page)!) indices.push(i);
  return indices.sort((a, b) => a - b).map(i => sources[i]!);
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
    characters: sourcesWithTermsIn<Character>(
      text, version, sources.characters, characterTries,
      characterTerms,
      (character) => characterPath(version, character.name),
      ({ name, aliases }) => ({ name, aliases: [...aliases] }),
      (old, source) => 'name' in old && old.name === source.name && sameTerms(old.aliases, source.aliases),
    ),
    lore: sourcesWithTermsIn<Lore>(
      text, version, sources.lore, loreTries,
      loreTerms,
      (entry) => loreEntryPath(version, entry),
      ({ title, id, category, keys }) => ({ title, id, category, keys: [...keys] }),
      (old, source) => 'title' in old && old.title === source.title && old.id === source.id
        && old.category === source.category && sameTerms(old.keys, source.keys),
    ),
  };
}
