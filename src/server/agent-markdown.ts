import 'server-only';

import type { Root, Text, PhrasingContent } from 'mdast';
import * as remarkParseModule from 'remark-parse';
import * as remarkStringifyModule from 'remark-stringify';
import type { Plugin } from 'unified';
import { unified } from 'unified';
import { SKIP, visit } from 'unist-util-visit';
import { stringify as stringifyYaml } from 'yaml';
import { VERSION_LABELS, VERSION_SELECTOR_ORDER, type VersionKey } from '../config/versions';
import { resolveMetadataBaseUrl } from '../config/site';
import {
  characterAffiliations,
  defaultCharacterPortraitAsset,
  hasFemalePortraitVariant,
  type CharacterRecord,
} from '../domain/character';
import { characterPath } from '../domain/characterRoute';
import { LORE_CATEGORIES, type LoreRecord } from '../domain/lore';
import { loreEntryPath } from '../domain/loreRoute';
import {
  createResolvedTermMatcher,
  type ResolvedTermMatcher,
  type TermResolutionCandidate,
} from '../domain/term-resolution';
import type { CharacterNavigationEntry, CharacterModalLoreLinkEntry } from './character-data';
import { loadDatasetIndex, loadLoreIndex } from './dataset';
import type { LoreCharacterLink, LoreIndexEntry } from './lore-data';

type FrontmatterValue = string | string[];
type FrontmatterRecord = Record<string, FrontmatterValue>;

type CharacterMarkdownData = {
  version: VersionKey;
  character: CharacterRecord;
  canonicalName: string;
  charactersForNavigation: readonly CharacterNavigationEntry[];
  loreEntriesForLinks: readonly CharacterModalLoreLinkEntry[];
};

type LoreMarkdownData = {
  version: VersionKey;
  entry: LoreRecord;
  characterLinks: readonly LoreCharacterLink[];
  loreEntriesForLinks: readonly LoreIndexEntry[];
};

type AutoLinkTarget = TermResolutionCandidate;

type DetailResponseOptions = {
  varyAccept?: boolean;
};

const YAML_STRINGIFY_OPTIONS = {
  version: '1.2',
  schema: 'core',
  collectionStyle: 'block',
  defaultKeyType: 'PLAIN',
  defaultStringType: 'QUOTE_DOUBLE',
  doubleQuotedAsJSON: true,
  singleQuote: false,
  blockQuote: false,
  lineWidth: 0,
  aliasDuplicateObjects: false,
  directives: false,
} as const;

const MARKDOWN_CONTENT_TYPE = 'text/markdown; charset=utf-8';
const TEXT_CONTENT_TYPE = 'text/plain; charset=utf-8';
const remarkParse = unwrapDefault<Plugin<[], string, Root>>(
  remarkParseModule.default ?? remarkParseModule,
);
const remarkStringify = unwrapDefault<Plugin<[Record<string, unknown>?], Root, string>>(
  remarkStringifyModule.default ?? remarkStringifyModule,
);

export function characterMarkdownPath(version: VersionKey, name: string): `/md/${VersionKey}/characters/${string}` {
  return `/md/${version}/characters/${encodeURIComponent(name)}`;
}

export function loreMarkdownPath(version: VersionKey, entry: Pick<LoreRecord, 'id' | 'category' | 'title'>): `/md/${VersionKey}/lore/${string}/${string}` {
  const publicPath = loreEntryPath(version, entry);
  return `/md${publicPath}` as `/md/${VersionKey}/lore/${string}/${string}`;
}

export function absoluteAgentUrl(path: string): string {
  return new URL(path, resolveMetadataBaseUrl()).toString();
}

export function createMarkdownDetailResponse(markdown: string, canonicalUrl: string, options: DetailResponseOptions = {}): Response {
  return new Response(markdown, {
    headers: detailMarkdownHeaders(canonicalUrl, options),
  });
}

export function createMarkdownDocumentResponse(markdown: string): Response {
  return new Response(markdown, {
    headers: {
      'Content-Type': MARKDOWN_CONTENT_TYPE,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export function createLlmsTxtResponse(text: string): Response {
  return new Response(text, {
    headers: {
      'Content-Type': TEXT_CONTENT_TYPE,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function renderCharacterMarkdown(data: CharacterMarkdownData): Promise<string> {
  const { version, character, canonicalName } = data;
  const canonicalUrl = absoluteAgentUrl(characterPath(version, canonicalName));
  const portrait = normalizeUrl(defaultCharacterPortraitAsset(character).image);
  const femalePortrait = hasFemalePortraitVariant(character)
    ? normalizeUrl(character.portraitVariants?.female?.image)
    : undefined;
  const affiliations = nonEmptyArray(characterAffiliations(character));
  const frontmatter = frontmatterRecord({
    type: 'character',
    language: 'zh-CN',
    version,
    versionLabel: VERSION_LABELS[version],
    title: canonicalName,
    canonical: canonicalUrl,
    aliases: nonEmptyArray(character.aliases),
    gender: character.gender,
    world: character.world,
    realm: character.realm,
    realmTier: character.realmTier,
    affiliations,
    identity: character.identity,
    position: character.position,
    portrait,
    femalePortrait,
  });

  const metadata = metadataList([
    ['Version', `${VERSION_LABELS[version]} (\`${version}\`)`],
    ['Canonical', canonicalUrl],
    ['Aliases', nonEmptyArray(character.aliases).join(', ')],
    ['Gender', character.gender],
    ['World', character.world],
    ['Realm', character.realm],
    ['Realm tier', character.realmTier],
    ['Affiliations', affiliations.join(', ')],
    ['Identity', character.identity],
    ['Position', character.position],
    ['Portrait', portrait],
    ['Female portrait', femalePortrait],
  ]);
  const linkedProfile = await linkMarkdownTerms(normalizeMarkdownContent(character.rawText), {
    targets: [
      ...characterTargets(version, data.charactersForNavigation),
      ...loreTargets(version, data.loreEntriesForLinks),
    ],
    excludeTerms: new Set([canonicalName, ...character.aliases]),
  });

  return joinMarkdownParts([
    serializeFrontmatter(frontmatter),
    `# ${canonicalName}`,
    '## Metadata',
    metadata,
    '## Profile',
    linkedProfile,
  ]);
}

export async function renderLoreMarkdown(data: LoreMarkdownData): Promise<string> {
  const { version, entry } = data;
  const canonicalUrl = absoluteAgentUrl(loreEntryPath(version, entry));
  const frontmatter = frontmatterRecord({
    type: 'lore',
    language: 'zh-CN',
    version,
    versionLabel: VERSION_LABELS[version],
    title: entry.title,
    canonical: canonicalUrl,
    category: entry.category,
    keys: nonEmptyArray(entry.keys),
  });

  const metadata = metadataList([
    ['Version', `${VERSION_LABELS[version]} (\`${version}\`)`],
    ['Canonical', canonicalUrl],
    ['Category', entry.category],
    ['Keys', nonEmptyArray(entry.keys).join(', ')],
  ]);
  const linkedEntry = await linkMarkdownTerms(normalizeMarkdownContent(entry.rawText), {
    targets: [
      ...characterTargets(version, data.characterLinks),
      ...loreTargets(version, data.loreEntriesForLinks),
    ],
    excludeTerms: new Set([entry.title, ...entry.keys]),
  });

  return joinMarkdownParts([
    serializeFrontmatter(frontmatter),
    `# ${entry.title}`,
    '## Metadata',
    metadata,
    '## Entry',
    linkedEntry,
  ]);
}

export async function renderAgentMarkdownSitemap(): Promise<string> {
  const sections: string[] = ['# Daoyuan Markdown Sitemap'];

  for (const version of VERSION_SELECTOR_ORDER) {
    const datasetIndex = await loadDatasetIndex(version);
    const loreIndex = await loadLoreIndex(version);
    const versionSections = [`## ${version}`, '### Characters'];

    versionSections.push(datasetIndex.characters
      .map((character) => markdownListLink(character.name, absoluteAgentUrl(characterPath(version, character.name))))
      .join('\n'));
    versionSections.push('### Lore');

    for (const category of LORE_CATEGORIES) {
      const entries = loreIndex.entries.filter((entry) => entry.category === category);
      if (entries.length === 0) continue;

      versionSections.push(`#### ${category}`);
      versionSections.push(entries
        .map((entry) => markdownListLink(entry.title, absoluteAgentUrl(loreEntryPath(version, entry))))
        .join('\n'));
    }

    sections.push(joinMarkdownParts(versionSections));
  }

  return `${joinMarkdownParts(sections)}\n`;
}

export function renderLlmsTxt(): string {
  const markdownSitemapUrl = absoluteAgentUrl('/sitemap.md');
  const xmlSitemapUrl = absoluteAgentUrl('/sitemap.xml');

  return `${joinMarkdownParts([
    '# Daoyuan Wiki',
    '> Daoyuan Wiki serves character and lore detail pages as HTML for humans and Markdown for agents.',
    '## Files',
    [
      markdownListLink('Markdown sitemap', markdownSitemapUrl, 'Canonical character and lore detail URLs with readable titles.'),
      markdownListLink('XML sitemap', xmlSitemapUrl, 'Canonical public pages for search crawlers.'),
    ].join('\n'),
    '## Agent Access',
    [
      `- Character detail pages: Use canonical character URLs from ${markdownSitemapUrl} and send \`Accept: text/markdown\` to receive Markdown.`,
      `- Lore detail pages: Use canonical lore entry URLs from ${markdownSitemapUrl} and send \`Accept: text/markdown\` to receive Markdown.`,
    ].join('\n'),
  ])}\n`;
}

function detailMarkdownHeaders(canonicalUrl: string, options: DetailResponseOptions): HeadersInit {
  return {
    'Content-Type': MARKDOWN_CONTENT_TYPE,
    'X-Content-Type-Options': 'nosniff',
    Link: `<${canonicalUrl}>; rel="canonical"`,
    ...(options.varyAccept ? { Vary: 'Accept' } : {}),
  };
}

function unwrapDefault<T>(value: unknown): T {
  let current = value;

  while (current && typeof current === 'object' && 'default' in current) {
    const next = (current as { default: unknown }).default;
    if (next === current) break;
    current = next;
  }

  return current as T;
}

function serializeFrontmatter(frontmatter: FrontmatterRecord): string {
  return `---\n${stringifyYaml(frontmatter, YAML_STRINGIFY_OPTIONS).trimEnd()}\n---`;
}

function frontmatterRecord(values: Record<string, FrontmatterValue | undefined>): FrontmatterRecord {
  const record: FrontmatterRecord = {};
  for (const [key, value] of Object.entries(values)) {
    if (Array.isArray(value)) {
      const cleaned = nonEmptyArray(value);
      if (cleaned.length > 0) record[key] = cleaned;
      continue;
    }

    const cleaned = nonEmpty(value);
    if (cleaned) record[key] = cleaned;
  }
  return record;
}

function nonEmpty(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function nonEmptyArray(values: readonly string[] | undefined): string[] {
  return [...new Set((values ?? []).map((value) => value.trim()).filter(Boolean))];
}

function normalizeUrl(value: string | undefined): string | undefined {
  const trimmed = nonEmpty(value);
  if (!trimmed) return undefined;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('/')) return absoluteAgentUrl(trimmed);
  return trimmed;
}

function metadataList(items: Array<[label: string, value: string | undefined]>): string {
  return items
    .map(([label, value]) => {
      const cleaned = nonEmpty(value);
      return cleaned ? `- ${label}: ${cleaned}` : '';
    })
    .filter(Boolean)
    .join('\n');
}

function joinMarkdownParts(parts: readonly string[]): string {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n\n');
}

function characterTargets(
  version: VersionKey,
  characters: readonly Pick<CharacterNavigationEntry, 'name' | 'aliases'>[],
): AutoLinkTarget[] {
  return characters.map((character) => ({
    id: `character:${character.name}`,
    kind: 'character',
    title: character.name,
    terms: [character.name, ...character.aliases].filter(Boolean),
    href: absoluteAgentUrl(characterPath(version, character.name)),
    priority: 10,
  }));
}

function loreTargets(version: VersionKey, entries: readonly Pick<LoreIndexEntry, 'id' | 'category' | 'title' | 'keys'>[]): AutoLinkTarget[] {
  return entries.map((entry) => ({
    id: `lore:${entry.category}:${entry.id}`,
    kind: 'lore',
    title: entry.title,
    terms: [entry.title, ...entry.keys].filter(Boolean),
    href: absoluteAgentUrl(loreEntryPath(version, entry)),
    category: entry.category,
    priority: 20,
  }));
}

async function linkMarkdownTerms(markdown: string, options: {
  targets: readonly AutoLinkTarget[];
  excludeTerms: ReadonlySet<string>;
}): Promise<string> {
  const matcher = createResolvedTermMatcher(linkableTargets(options.targets, options.excludeTerms));

  const processor = unified()
    .use(remarkParse)
    .use(() => (tree: Root) => {
      linkTextNodes(tree, matcher);
    })
    .use(remarkStringify, {
      bullet: '-',
      fences: true,
      rule: '-',
      ruleRepetition: 3,
    });
  const file = await processor.process(markdown);
  return String(file).trim();
}

function linkableTargets(targets: readonly AutoLinkTarget[], excludeTerms: ReadonlySet<string>): AutoLinkTarget[] {
  return targets
    .map((target) => ({
      ...target,
      terms: target.terms
        .map((term) => term.trim())
        .filter((term) => term && !excludeTerms.has(term)),
    }))
    .filter((target) => target.terms.length > 0);
}

function linkTextNodes(tree: Root, matcher: ResolvedTermMatcher<AutoLinkTarget>) {
  visit(tree, (node, index, parent) => {
    if (node.type === 'link' || node.type === 'linkReference' || node.type === 'code' || node.type === 'inlineCode') {
      return SKIP;
    }

    if (node.type !== 'text' || !parent || index == null || !Array.isArray(parent.children)) return;

    const parts = splitTextNode(node, matcher);
    if (!parts) return;

    parent.children.splice(index, 1, ...parts);
    return [SKIP, index + parts.length];
  });
}

function splitTextNode(node: Text, matcher: ResolvedTermMatcher<AutoLinkTarget>): PhrasingContent[] | null {
  const matches = matcher.findMatches(node.value);
  if (matches.length === 0) return null;

  const parts: PhrasingContent[] = [];
  let lastIndex = 0;

  for (const match of matches) {
    const start = match.start;
    if (start > lastIndex) {
      parts.push({ type: 'text', value: node.value.slice(lastIndex, start) });
    }
    parts.push({
      type: 'link',
      url: match.primary.href,
      children: [{ type: 'text', value: match.text }],
    });
    lastIndex = match.end;
  }

  if (lastIndex < node.value.length) {
    parts.push({ type: 'text', value: node.value.slice(lastIndex) });
  }
  return parts;
}

function normalizeMarkdownContent(text: string): string {
  if (!text) return '';

  let normalized = text.replace(/[\u00A0\u3000]/g, ' ');
  const lines = normalized.split('\n');
  let minIndent = Infinity;

  for (const line of lines) {
    if (line.trim().length === 0) continue;
    const match = line.match(/^([ \t]*)/);
    if (!match) continue;
    minIndent = Math.min(minIndent, match[1].length);
  }

  if (minIndent > 0 && minIndent !== Infinity) {
    const indentRegex = new RegExp(`^[ \\t]{${minIndent}}`, 'gm');
    normalized = normalized.replace(indentRegex, '');
  }

  return normalized
    .replace(/\*\*([^\n*]*[^\s\n*]+[^\n*]*)\*\*([\u4e00-\u9fa5a-zA-Z0-9])/g, '**$1** $2')
    .trim();
}

function markdownListLink(label: string, href: string, description?: string): string {
  const suffix = description ? `: ${description}` : '';
  return `- [${escapeMarkdownLinkLabel(label)}](${href})${suffix}`;
}

function escapeMarkdownLinkLabel(value: string): string {
  return value.replace(/([\\[\]])/g, '\\$1');
}
