import 'server-only';

import type { Root } from 'mdast';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { stringify as stringifyYaml } from 'yaml';
import { VERSION_LABELS, type VersionKey } from '@daoyuan/content/versioning';
import {
  characterAffiliations,
  characterPrimaryPortraitFor,
  hasFemalePortraitVariant,
  type CharacterLinkEntry,
  type CharacterNavigationEntry,
} from '@daoyuan/content/character/domain';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { characterPath } from '@daoyuan/content/character/routes';
import type { LoreIndexEntry, LoreRecord } from '@daoyuan/content/lore/domain';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import {
  characterTerms,
  createResolvedTermMatcher,
  loreTerms,
  type ResolvedTermMatcher,
  type TermResolutionCandidate,
} from '@daoyuan/content/terms/domain';
import { linkResolvedTerms, normalizeCatalogMarkdown } from '@daoyuan/content/terms/markdown-text';
import {
  wikiEntryOwnSource,
  type WikiEntryDocument,
  type WikiWorkshopCharacterIndex,
  type WikiWorkshopLoreIndex,
  type WikiWorkshopPackage,
} from '@daoyuan/content/wiki-dataset';
import {
  characterTermRecordId,
  loreTermRecordId,
  type WikiEntryKind,
} from '@daoyuan/content/wiki-dataset/identity';
import { WIKI_CHARACTER_FACET_FIELDS } from '@daoyuan/content/wiki-dataset/character-facets';
import {
  distinctWikiEntryKeywords,
  wikiEntryBodyWithoutTitleHeadings,
} from '@daoyuan/content/wiki-dataset/presentation';
import {
  workshopEntryPath,
  workshopListPath,
  workshopListPathOfPackage,
} from '@daoyuan/content/wiki-dataset/routes';
import { workshopPackagePagePath } from '@daoyuan/content/workshop-identity';
import { loadLoreCatalogIndex, type CatalogSource } from '@daoyuan/data/server/catalog';
import { absolutePublicUrl } from '@daoyuan/publishing/paths';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

type FrontmatterValue = string | string[];
type FrontmatterRecord = Record<string, FrontmatterValue>;

type CharacterMarkdownData = {
  /** App-selected public site URL for canonical and link targets. */
  siteUrl: URL;
  version: VersionKey;
  character: CharacterRecord;
  canonicalName: string;
  charactersForNavigation: readonly CharacterNavigationEntry[];
  loreEntriesForLinks: readonly LoreIndexEntry[];
};

type LoreMarkdownData = {
  siteUrl: URL;
  version: VersionKey;
  entry: LoreRecord;
  characterLinks: readonly CharacterLinkEntry[];
  loreEntriesForLinks: readonly LoreIndexEntry[];
};

type WorkshopEntryMarkdownData = {
  siteUrl: URL;
  /** The Workshop package of the entry's Dataset. */
  packageId: string;
  packageTitle: string;
  document: WikiEntryDocument;
};

/** The catalog's Workshop indexes as the Markdown sitemap lists them; null where it publishes none. */
type WorkshopMarkdownSitemapIndexes = Readonly<{
  characters: WikiWorkshopCharacterIndex | null;
  lore: WikiWorkshopLoreIndex | null;
}>;

type AutoLinkTarget = TermResolutionCandidate;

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

/** A detail page's Markdown and the canonical URL its frontmatter names. */
export type MarkdownDetail = Readonly<{ markdown: string; canonicalUrl: string }>;

export function createMarkdownDetailResponse({ markdown, canonicalUrl }: MarkdownDetail): Response {
  return new Response(markdown, {
    headers: detailMarkdownHeaders(canonicalUrl),
  });
}

export function createMarkdownSitemapResponse(
  markdown: string,
  cacheHeaders: Readonly<Record<string, string>>,
): Response {
  return new Response(markdown, {
    headers: {
      ...cacheHeaders,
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

export function renderCharacterMarkdown(data: CharacterMarkdownData): Promise<MarkdownDetail> {
  return runPromise(Effect.gen(function* () {
    const { siteUrl, version, character, canonicalName } = data;
    const canonicalUrl = absolutePublicUrl(siteUrl, characterPath(version, canonicalName));
    const portrait = normalizeUrl(siteUrl, characterPrimaryPortraitFor(character)?.url);
    const femalePortrait = hasFemalePortraitVariant(character)
      ? normalizeUrl(siteUrl, characterPrimaryPortraitFor(character, 'female')?.url)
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
    const linkedProfile = yield* linkMarkdownTerms(normalizeCatalogMarkdown(character.rawText), {
      matcher: versionTermMatcher(siteUrl, version, data.charactersForNavigation, data.loreEntriesForLinks),
      excludeTerms: new Set(characterTerms(character)),
    });

    const markdown = joinMarkdownParts([
      serializeFrontmatter(frontmatter),
      `# ${canonicalName}`,
      '## Metadata',
      metadata,
      '## Profile',
      linkedProfile,
    ]);
    return { markdown, canonicalUrl };
  }));
}

export function renderLoreMarkdown(data: LoreMarkdownData): Promise<MarkdownDetail> {
  return runPromise(Effect.gen(function* () {
    const { siteUrl, version, entry } = data;
    const canonicalUrl = absolutePublicUrl(siteUrl, loreEntryPath(version, entry));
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
    const linkedEntry = yield* linkMarkdownTerms(normalizeCatalogMarkdown(entry.rawText), {
      matcher: versionTermMatcher(siteUrl, version, data.characterLinks, data.loreEntriesForLinks),
      excludeTerms: new Set(loreTerms(entry)),
    });

    const markdown = joinMarkdownParts([
      serializeFrontmatter(frontmatter),
      `# ${entry.title}`,
      '## Metadata',
      metadata,
      '## Entry',
      linkedEntry,
    ]);
    return { markdown, canonicalUrl };
  }));
}

/**
 * A Workshop entry: its provenance, summary and authored Markdown body. Its
 * body links no builtin character or Lore terms, which belong to other
 * Datasets.
 */
export function renderWorkshopEntryMarkdown(data: WorkshopEntryMarkdownData): MarkdownDetail {
  const { siteUrl, packageId, packageTitle, document } = data;
  const canonicalUrl = absolutePublicUrl(siteUrl, workshopEntryPath(document.kind, document.id));
  const packageUrl = absolutePublicUrl(siteUrl, workshopListPathOfPackage(document.kind, packageId));
  const workshopUrl = absolutePublicUrl(siteUrl, workshopPackagePagePath(packageId));
  const source = wikiEntryOwnSource(document);
  const sourceVersion = source.kind === 'workshop' ? source.version : undefined;
  // A character's facets under their field names, then the properties they do not cover.
  const facets = document.kind === 'character'
    ? [
      ...WIKI_CHARACTER_FACET_FIELDS.flatMap((field) => {
        const value = document.facets[field];
        return value === undefined ? [] : [[field, value] as const];
      }),
      ...Object.entries(document.extras ?? {}),
    ]
    : [];
  // The document is headed by its title and lists its aliases: neither is repeated.
  const keywords = nonEmptyArray(distinctWikiEntryKeywords(document));
  const frontmatter = frontmatterRecord({
    type: document.kind,
    source: 'workshop',
    title: document.title,
    canonical: canonicalUrl,
    package: packageTitle,
    packageId,
    packageUrl,
    workshopUrl,
    sourceVersion,
    aliases: nonEmptyArray(document.aliases),
    keywords,
    category: document.kind === 'lore' ? document.category : undefined,
    facets: facets.map(([name, value]) => `${name}: ${value}`),
    images: document.images.map(({ url }) => url),
  });

  const metadata = metadataList([
    ['Source', `Workshop package ${packageTitle} (\`${packageId}\`)${sourceVersion ? `, release ${sourceVersion}` : ''}`],
    ['Canonical', canonicalUrl],
    ['Package', packageUrl],
    ['Workshop', workshopUrl],
    ['Aliases', nonEmptyArray(document.aliases).join(', ')],
    ['Keywords', keywords.join(', ')],
    ['Category', document.kind === 'lore' ? document.category : undefined],
    ...facets.map(([name, value]): [string, string] => [name, value]),
  ]);

  const markdown = joinMarkdownParts([
    serializeFrontmatter(frontmatter),
    `# ${document.title}`,
    '## Metadata',
    metadata,
    ...(document.summary.trim() ? ['## Summary', normalizeCatalogMarkdown(document.summary)] : []),
    document.kind === 'lore' ? '## Entry' : '## Profile',
    normalizeCatalogMarkdown(wikiEntryBodyWithoutTitleHeadings(document.body, document.title)),
  ]);
  return { markdown, canonicalUrl };
}

/** Index entries grouped by package, in the index's package order. */
function entriesByPackage<Entry extends Readonly<{ packageId: string }>>(
  packages: readonly WikiWorkshopPackage[],
  entries: readonly Entry[],
): readonly Readonly<WikiWorkshopPackage & { entries: readonly Entry[] }>[] {
  const byPackage = new Map<string, Entry[]>();
  for (const entry of entries) {
    const packageEntries = byPackage.get(entry.packageId);
    if (packageEntries) packageEntries.push(entry);
    else byPackage.set(entry.packageId, [entry]);
  }
  return packages.map(({ packageId, title }) => ({
    packageId,
    title,
    entries: byPackage.get(packageId) ?? [],
  }));
}

/**
 * One Workshop list and its entries by package: each package links to the
 * list narrowed to it, then lists its entries; Lore entries go under their
 * categories in order of first appearance.
 */
function workshopSitemapSections(siteUrl: URL, indexes: WorkshopMarkdownSitemapIndexes): string[] {
  const link = (kind: WikiEntryKind, entry: Readonly<{ id: string; title: string }>) => markdownListLink(
    entry.title,
    absolutePublicUrl(siteUrl, workshopEntryPath(kind, entry.id)),
  );
  const packageLink = (kind: WikiEntryKind, label: string, packageId: string) => markdownListLink(
    label,
    absolutePublicUrl(siteUrl, workshopListPathOfPackage(kind, packageId)),
    packageId,
  );
  const sections: string[] = [];
  const { characters, lore } = indexes;
  if (characters !== null && characters.characters.length > 0) {
    const parts = [
      '## Workshop characters',
      markdownListLink('Workshop characters', absolutePublicUrl(siteUrl, workshopListPath('character'))),
    ];
    for (const workshopPackage of entriesByPackage(characters.packages, characters.characters)) {
      parts.push(`### ${workshopPackage.title}`, [
        packageLink('character', 'Package characters', workshopPackage.packageId),
        ...workshopPackage.entries.map((entry) => link('character', entry)),
      ].join('\n'));
    }
    sections.push(joinMarkdownParts(parts));
  }
  if (lore !== null && lore.lore.length > 0) {
    const parts = [
      '## Workshop Lore',
      markdownListLink('Workshop Lore', absolutePublicUrl(siteUrl, workshopListPath('lore'))),
    ];
    for (const workshopPackage of entriesByPackage(lore.packages, lore.lore)) {
      parts.push(`### ${workshopPackage.title}`, packageLink('lore', 'Package Lore', workshopPackage.packageId));
      const categories = new Map<string, string[]>();
      for (const entry of workshopPackage.entries) {
        const links = categories.get(entry.category);
        if (links) links.push(link('lore', entry));
        else categories.set(entry.category, [link('lore', entry)]);
      }
      for (const [category, links] of categories) parts.push(`#### ${category}`, links.join('\n'));
    }
    sections.push(joinMarkdownParts(parts));
  }
  return sections;
}

/** The catalog indexes the Markdown sitemap lists, from the App's selected catalog source. */
type AgentMarkdownSitemapCatalog = Pick<CatalogSource, 'loadDatasetIndex' | 'loadLoreIndex'>;

/**
 * Lists the given versions in order, then the Workshop lists; the App passes
 * the versions it publishes, newest first, and its catalog's Workshop indexes.
 */
export function renderAgentMarkdownSitemap(
  siteUrl: URL,
  catalog: AgentMarkdownSitemapCatalog,
  versions: readonly VersionKey[],
  workshop: WorkshopMarkdownSitemapIndexes,
): Promise<string> {
  return runPromise(Effect.gen(function* () {
    const sections: string[] = ['# Daoyuan Markdown Sitemap'];

    for (const version of versions) {
      const datasetIndex = yield* portStep(() => catalog.loadDatasetIndex(version));
      const { groups } = yield* portStep(() => loadLoreCatalogIndex(catalog, version));
      const versionSections = [`## ${version}`, '### Characters'];

      versionSections.push(datasetIndex.characters
        .map((character) => markdownListLink(character.name, absolutePublicUrl(siteUrl, characterPath(version, character.name))))
        .join('\n'));
      versionSections.push('### Lore');

      for (const { category, entries } of groups) {
        versionSections.push(`#### ${category}`);
        versionSections.push(entries
          .map((entry) => markdownListLink(entry.title, absolutePublicUrl(siteUrl, loreEntryPath(version, entry))))
          .join('\n'));
      }

      sections.push(joinMarkdownParts(versionSections));
    }
    sections.push(...workshopSitemapSections(siteUrl, workshop));

    return `${joinMarkdownParts(sections)}\n`;
  }));
}

export function renderLlmsTxt(siteUrl: URL): string {
  const markdownSitemapUrl = absolutePublicUrl(siteUrl, '/sitemap.md');
  const xmlSitemapUrl = absolutePublicUrl(siteUrl, '/sitemap.xml');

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

function detailMarkdownHeaders(canonicalUrl: string): HeadersInit {
  return {
    'Content-Type': MARKDOWN_CONTENT_TYPE,
    'X-Content-Type-Options': 'nosniff',
    Link: `<${canonicalUrl}>; rel="canonical"`,
  };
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

function normalizeUrl(siteUrl: URL, value: string | undefined): string | undefined {
  const trimmed = nonEmpty(value);
  if (!trimmed) return undefined;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('/')) return absolutePublicUrl(siteUrl, trimmed);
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

type CachedVersionTermMatcher = {
  /** The link sources the matcher was built from, serialized. */
  sources: string;
  matcher: ResolvedTermMatcher<AutoLinkTarget>;
};

/** Most site URL and version pairs a process serves; older matchers are rebuilt on demand. */
const VERSION_TERM_MATCHER_LIMIT = 16;
const versionTermMatchers = new Map<string, CachedVersionTermMatcher>();

/**
 * The term matcher over a version's characters and Lore entries. Every detail
 * page of a version links the same terms, so the matcher is built once per
 * site URL, version and link sources; a page's own names are excluded per
 * match instead.
 */
function versionTermMatcher(
  siteUrl: URL,
  version: VersionKey,
  characters: readonly CharacterLinkEntry[],
  loreEntries: readonly LoreIndexEntry[],
): ResolvedTermMatcher<AutoLinkTarget> {
  const key = `${siteUrl.href}\n${version}`;
  const sources = JSON.stringify([
    characters.map(({ name, aliases }) => [name, aliases]),
    loreEntries.map(({ id, category, title, keys }) => [id, category, title, keys]),
  ]);
  const cached = versionTermMatchers.get(key);
  if (cached?.sources === sources) return cached.matcher;

  const matcher = createResolvedTermMatcher([
    ...characterTargets(siteUrl, version, characters),
    ...loreTargets(siteUrl, version, loreEntries),
  ]);
  versionTermMatchers.delete(key);
  versionTermMatchers.set(key, { sources, matcher });
  if (versionTermMatchers.size > VERSION_TERM_MATCHER_LIMIT) {
    const oldest = versionTermMatchers.keys().next();
    if (!oldest.done) versionTermMatchers.delete(oldest.value);
  }
  return matcher;
}

function characterTargets(
  siteUrl: URL,
  version: VersionKey,
  characters: readonly CharacterLinkEntry[],
): AutoLinkTarget[] {
  return characters.map((character) => ({
    id: characterTermRecordId(character.name),
    kind: 'character',
    title: character.name,
    terms: characterTerms(character),
    href: absolutePublicUrl(siteUrl, characterPath(version, character.name)),
  }));
}

function loreTargets(
  siteUrl: URL,
  version: VersionKey,
  entries: readonly LoreIndexEntry[],
): AutoLinkTarget[] {
  return entries.map((entry) => ({
    id: loreTermRecordId(entry),
    kind: 'lore',
    title: entry.title,
    terms: loreTerms(entry),
    href: absolutePublicUrl(siteUrl, loreEntryPath(version, entry)),
    category: entry.category,
  }));
}

const linkMarkdownTerms = Effect.fn('publishing.link-markdown-terms')(function* (markdown: string, options: {
  matcher: ResolvedTermMatcher<AutoLinkTarget>;
  excludeTerms: ReadonlySet<string>;
}): Effect.fn.Return<string, unknown> {
  const processor = unified()
    .use(remarkParse)
    .use(() => (tree: Root) => {
      linkResolvedTerms(
        tree,
        (text) => options.matcher.findMatches(text, { excludeTerms: options.excludeTerms }),
        ({ primary }) => primary.href,
      );
    })
    .use(remarkStringify, {
      bullet: '-',
      fences: true,
      rule: '-',
      ruleRepetition: 3,
    });
  const file = yield* portStep(() => processor.process(markdown.trim()));
  return String(file).trim();
});

function markdownListLink(label: string, href: string, description?: string): string {
  const suffix = description ? `: ${description}` : '';
  return `- [${escapeMarkdownLinkLabel(label)}](${href})${suffix}`;
}

function escapeMarkdownLinkLabel(value: string): string {
  return value.replace(/([\\[\]])/g, '\\$1');
}
