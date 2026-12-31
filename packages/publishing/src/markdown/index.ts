import 'server-only';

import type { Root } from 'mdast';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { VERSION_LABELS, type VersionKey } from '@daoyuan/content/versioning';
import {
  characterAffiliations,
  characterPrimaryPortraitFor,
  hasFemalePortraitVariant,
  type CharacterLinkEntry,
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
  type WikiResourceRevision,
} from '@daoyuan/content/wiki-dataset';
import {
  characterTermRecordId,
  loreTermRecordId,
} from '@daoyuan/content/wiki-dataset/identity';
import { WIKI_CHARACTER_FACET_FIELDS } from '@daoyuan/content/wiki-dataset/character-facets';
import {
  distinctWikiEntryKeywords,
  wikiEntryBodyWithoutTitleHeadings,
} from '@daoyuan/content/wiki-dataset/presentation';
import {
  workshopEntryPath,
  workshopListPathOfPackage,
  type WikiCitedEntryLink,
} from '@daoyuan/content/wiki-dataset/routes';
import { workshopPackagePagePath } from '@daoyuan/content/workshop-identity';
import type { CatalogSource } from '@daoyuan/data/server/catalog';
import { absolutePublicUrl, markdownPath } from '@daoyuan/publishing/paths';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { characterNavigation, loreNavigation, workshopEntryNavigation } from './directories';
import {
  linkList,
  markdownDocument,
  markdownLinkUrl,
  metadataList,
  nonEmpty,
  nonEmptyArray,
  type MarkdownDocument,
} from './document';

export {
  renderAgentMarkdownSitemap,
  renderCharacterDirectory,
  renderFortuneCategory,
  renderFortuneDirectory,
  renderLoreCategoryDirectory,
  renderLoreDirectory,
  renderSiteDirectory,
  renderVersionDirectory,
  renderWorkshopDirectory,
} from './directories';
export {
  createLlmsTxtResponse,
  createMarkdownDocumentResponse,
  createMarkdownSitemapResponse,
} from './document';
export { renderLlmsTxt } from './llms-txt';

type VersionMarkdownSource = {
  /** App-selected public site URL for canonical and link targets. */
  siteUrl: URL;
  version: VersionKey;
  /** Both link indexes come from the same immutable Dataset manifest. */
  manifestRevision: WikiResourceRevision;
  catalog: Pick<CatalogSource, 'loadDatasetIndex' | 'loadLoreIndex'>;
};

type VersionMarkdownData = Awaited<ReturnType<typeof prepareMarkdownEdition>>;

type CharacterMarkdownData = VersionMarkdownData & {
  character: CharacterRecord;
  canonicalName: string;
};

type LoreMarkdownData = VersionMarkdownData & {
  entry: LoreRecord;
};

type WorkshopEntryMarkdownData = {
  siteUrl: URL;
  /** The Workshop package of the entry's Dataset. */
  packageId: string;
  packageTitle: string;
  document: WikiEntryDocument;
  /** The entries it cites that the catalog shows, by their public pages. */
  citations?: readonly WikiCitedEntryLink[];
};

type AutoLinkTarget = TermResolutionCandidate;

export function renderCharacterMarkdown(data: CharacterMarkdownData): Promise<MarkdownDocument> {
  return runPromise(Effect.gen(function* () {
    const { siteUrl, version, character, canonicalName } = data;
    const canonicalPath = characterPath(version, canonicalName);
    const portrait = normalizeUrl(siteUrl, characterPrimaryPortraitFor(character)?.url);
    const femalePortrait = hasFemalePortraitVariant(character)
      ? normalizeUrl(siteUrl, characterPrimaryPortraitFor(character, 'female')?.url)
      : undefined;
    const affiliations = nonEmptyArray(characterAffiliations(character));
    const metadata = metadataList([
      ['Version', `${VERSION_LABELS[version]} (\`${version}\`)`],
      ['Canonical', absolutePublicUrl(siteUrl, canonicalPath)],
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
      matcher: data.matcher,
      excludeTerms: new Set(characterTerms(character)),
    });

    return markdownDocument({
      siteUrl,
      title: canonicalName,
      canonicalPath,
      frontmatter: [
        { type: 'character', language: 'zh-CN', version, versionLabel: VERSION_LABELS[version] },
        {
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
        },
      ],
      parts: ['## Metadata', metadata, '## Profile', linkedProfile],
      navigation: characterNavigation(version),
    });
  }));
}

export function renderLoreMarkdown(data: LoreMarkdownData): Promise<MarkdownDocument> {
  return runPromise(Effect.gen(function* () {
    const { siteUrl, version, entry } = data;
    const canonicalPath = loreEntryPath(version, entry);
    const metadata = metadataList([
      ['Version', `${VERSION_LABELS[version]} (\`${version}\`)`],
      ['Canonical', absolutePublicUrl(siteUrl, canonicalPath)],
      ['Category', entry.category],
      ['Keys', nonEmptyArray(entry.keys).join(', ')],
    ]);
    const linkedEntry = yield* linkMarkdownTerms(normalizeCatalogMarkdown(entry.rawText), {
      matcher: data.matcher,
      excludeTerms: new Set(loreTerms(entry)),
    });

    return markdownDocument({
      siteUrl,
      title: entry.title,
      canonicalPath,
      frontmatter: [
        { type: 'lore', language: 'zh-CN', version, versionLabel: VERSION_LABELS[version] },
        { category: entry.category, keys: nonEmptyArray(entry.keys) },
      ],
      parts: ['## Metadata', metadata, '## Entry', linkedEntry],
      navigation: loreNavigation(version, entry.category),
    });
  }));
}

/**
 * A Workshop entry: its provenance, summary, authored Markdown body and the
 * entries it cites. Its body links no builtin character or Lore terms, which
 * belong to other Datasets.
 */
export function renderWorkshopEntryMarkdown(data: WorkshopEntryMarkdownData): MarkdownDocument {
  const { siteUrl, packageId, packageTitle, document, citations = [] } = data;
  const canonicalPath = workshopEntryPath(document.kind, document.id);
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
  const metadata = metadataList([
    ['Source', `Workshop package ${packageTitle} (\`${packageId}\`)${sourceVersion ? `, release ${sourceVersion}` : ''}`],
    ['Canonical', absolutePublicUrl(siteUrl, canonicalPath)],
    ['Package', packageUrl],
    ['Workshop application', workshopUrl],
    ['Aliases', nonEmptyArray(document.aliases).join(', ')],
    ['Keywords', keywords.join(', ')],
    ['Category', document.kind === 'lore' ? document.category : undefined],
    ...facets.map(([name, value]): [string, string] => [name, value]),
  ]);

  return markdownDocument({
    siteUrl,
    title: document.title,
    canonicalPath,
    frontmatter: [
      { type: document.kind, source: 'workshop' },
      {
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
      },
    ],
    parts: [
      '## Metadata',
      metadata,
      ...(document.summary.trim() ? ['## Summary', normalizeCatalogMarkdown(document.summary)] : []),
      document.kind === 'lore' ? '## Entry' : '## Profile',
      normalizeCatalogMarkdown(wikiEntryBodyWithoutTitleHeadings(document.body, document.title)),
      ...(citations.length === 0 ? [] : ['## Related entries', linkList(siteUrl, citations.map(({ title, path, version }) => ({
        label: title,
        path: markdownPath(path),
        description: version && `edition ${VERSION_LABELS[version]}`,
      })))]),
    ],
    navigation: workshopEntryNavigation(document.kind, { packageId, title: packageTitle }),
  });
}

function normalizeUrl(siteUrl: URL, value: string | undefined): string | undefined {
  const trimmed = nonEmpty(value);
  if (!trimmed) return undefined;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('/')) return absolutePublicUrl(siteUrl, trimmed);
  return trimmed;
}

/** Most pinned editions a process serves; older matchers are rebuilt on demand. */
const VERSION_TERM_MATCHER_LIMIT = 16;
const versionTermMatchers = new Map<string, ResolvedTermMatcher<AutoLinkTarget>>();

/**
 * The term matcher over a version's characters and Lore entries. Every detail
 * page of a version links the same terms, so the matcher is built once per
 * site URL, version and manifest; a page's own names are excluded per
 * match instead.
 */
const versionTermMatcher = Effect.fn('publishing.version-term-matcher')(function* ({
  siteUrl, version, manifestRevision, catalog,
}: VersionMarkdownSource) {
  const key = `${siteUrl.href}\n${version}\n${manifestRevision}`;
  const cached = versionTermMatchers.get(key);
  if (cached) return cached;

  const [index, lore] = yield* Effect.all([
    portStep(() => catalog.loadDatasetIndex(version)),
    portStep(() => catalog.loadLoreIndex(version)),
  ], { concurrency: 'unbounded' });
  // Concurrent requests own their reads, but only the first to finish builds the matcher.
  const built = versionTermMatchers.get(key);
  if (built) return built;
  const matcher = createResolvedTermMatcher([
    ...characterTargets(siteUrl, version, index.characters),
    ...loreTargets(siteUrl, version, lore.entries),
  ]);
  versionTermMatchers.set(key, matcher);
  if (versionTermMatchers.size > VERSION_TERM_MATCHER_LIMIT) {
    const oldest = versionTermMatchers.keys().next();
    if (!oldest.done) versionTermMatchers.delete(oldest.value);
  }
  return matcher;
});

/** Prepare the link targets in parallel with a route's entry read. */
export function prepareMarkdownEdition(source: VersionMarkdownSource) {
  const { siteUrl, version } = source;
  return runPromise(Effect.map(versionTermMatcher(source), (matcher) => ({ siteUrl, version, matcher })));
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
    href: markdownLinkUrl(siteUrl, markdownPath(characterPath(version, character.name))),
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
    href: markdownLinkUrl(siteUrl, markdownPath(loreEntryPath(version, entry))),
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
