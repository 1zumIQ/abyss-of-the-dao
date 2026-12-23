import 'server-only';

import { characterPath } from '@daoyuan/content/character/routes';
import { displayFortuneName, type FortuneCategoryId, type FortuneCategorySummary } from '@daoyuan/content/fortune/domain';
import { fortuneIndexPath } from '@daoyuan/content/fortune/routes';
import type { LoreCategory, LoreIndexEntry } from '@daoyuan/content/lore/domain';
import { loreCategoryPath, loreEntryPath, loreIndexPath } from '@daoyuan/content/lore/routes';
import { normalizeCatalogMarkdown } from '@daoyuan/content/terms/markdown-text';
import { VERSION_LABELS, versionPath, type VersionKey } from '@daoyuan/content/versioning';
import type { WikiWorkshopPackage } from '@daoyuan/content/wiki-dataset';
import { WIKI_ENTRY_KINDS, type WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import {
  WORKSHOP_WIKI_PATH,
  workshopEntryPath,
  workshopListPath,
  workshopListPathOfPackage,
} from '@daoyuan/content/wiki-dataset/routes';
import {
  groupWorkshopEntries,
  type WikiWorkshopEntryGroup,
  type WikiWorkshopEntryLink,
  type WikiWorkshopIndexes,
} from '@daoyuan/content/wiki-dataset/workshop-groups';
import { workshopPackagePagePath } from '@daoyuan/content/workshop-identity';
import { loadLoreCatalogIndex, type CatalogSource } from '@daoyuan/data/server/catalog';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  absolutePublicUrl,
  characterDirectoryMarkdownPath,
  fortuneCategoryMarkdownPath,
  MARKDOWN_ROOT_PATH,
  markdownPath,
} from '@daoyuan/publishing/paths';
import * as Effect from 'effect/Effect';

import {
  joinMarkdownParts,
  linkList,
  markdownDocument,
  markdownLinkUrl,
  metadataList,
  type MarkdownDocument,
  type MarkdownLink,
} from './document';

/** The catalog indexes directories list, from the App's selected catalog source. */
type DirectoryCatalog = Pick<CatalogSource, 'loadDatasetIndex' | 'loadLoreIndex' | 'loadFortuneIndex'>;

type VersionDirectory = Readonly<{ siteUrl: URL; catalog: DirectoryCatalog; version: VersionKey }>;

const KIND_TITLE = { character: 'Workshop characters', lore: 'Workshop Lore' } as const satisfies Record<WikiEntryKind, string>;
const WORKSHOP_TITLE = 'Community Wiki';

/** A path's Markdown representation as a link. */
const documentLink = (label: string, page: `/${string}`, description?: string): MarkdownLink => (
  { label, path: markdownPath(page), description }
);

const ROOT_LINK: MarkdownLink = { label: 'All sources', path: MARKDOWN_ROOT_PATH };
const versionLink = (version: VersionKey) => documentLink(`Edition ${VERSION_LABELS[version]}`, versionPath(version));
const charactersLink = (version: VersionKey, count?: number): MarkdownLink => (
  { label: 'Characters', path: characterDirectoryMarkdownPath(version), description: count?.toString() }
);
const loreLink = (version: VersionKey, count?: number) => documentLink('Lore', loreIndexPath(version), count?.toString());
const fortunesLink = (version: VersionKey, count?: number) => documentLink('Fortunes', fortuneIndexPath(version), count?.toString());

/** The directories above a builtin character. */
export const characterNavigation = (version: VersionKey): readonly MarkdownLink[] => (
  [charactersLink(version), versionLink(version), ROOT_LINK]
);

/** The directories above a builtin Lore entry. */
export const loreNavigation = (version: VersionKey, category: LoreCategory): readonly MarkdownLink[] => (
  [documentLink(category, loreCategoryPath(version, category)), loreLink(version), versionLink(version), ROOT_LINK]
);

/** The directories above a Workshop entry: its package's group, its kind and the source's home. */
export const workshopEntryNavigation = (kind: WikiEntryKind, workshopPackage: WikiWorkshopPackage): readonly MarkdownLink[] => [
  packageGroupLink(workshopPackage),
  documentLink(KIND_TITLE[kind], workshopListPath(kind)),
  documentLink(WORKSHOP_TITLE, WORKSHOP_WIKI_PATH),
  ROOT_LINK,
];

function versionDirectory(
  siteUrl: URL,
  version: VersionKey,
  directory: Readonly<{ title: string; canonicalPath: string; parts: readonly string[]; navigation: readonly MarkdownLink[] }>,
): MarkdownDocument {
  return markdownDocument({
    siteUrl,
    ...directory,
    title: `${directory.title} (${VERSION_LABELS[version]})`,
    frontmatter: [{ type: 'directory', language: 'zh-CN', version, versionLabel: VERSION_LABELS[version] }],
  });
}

/** What a version publishes, counted from its indexes. */
const readVersion = Effect.fn('publishing.directories.read-version')(function* (
  catalog: DirectoryCatalog,
  version: VersionKey,
) {
  const [characters, lore, fortunes] = yield* Effect.all([
    portStep(() => catalog.loadDatasetIndex(version)),
    portStep(() => loadLoreCatalogIndex(catalog, version)),
    portStep(() => catalog.loadFortuneIndex(version)),
  ], { concurrency: 'unbounded' });
  return {
    characters: characters.characters,
    loreGroups: lore.groups,
    loreCount: lore.entries.length,
    fortuneCategories: fortunes.categories,
    fortuneCount: fortunes.fortunes.length,
  };
});

/**
 * `/md`: every published source. The App passes the versions it publishes,
 * newest first, the one it opens by default, and the Workshop indexes unless
 * Workshop browsing is off.
 */
export function renderSiteDirectory({ siteUrl, catalog, versions, currentVersion, workshop }: Readonly<{
  siteUrl: URL;
  catalog: DirectoryCatalog;
  versions: readonly VersionKey[];
  currentVersion: VersionKey;
  workshop: WikiWorkshopIndexes;
}>): Promise<MarkdownDocument> {
  return runPromise(Effect.gen(function* () {
    const editions = yield* Effect.forEach(versions, (version) => Effect.map(readVersion(catalog, version), (published): MarkdownLink => ({
      ...versionLink(version),
      description: [
        ...(version === currentVersion ? ['current edition'] : []),
        `characters: ${published.characters.length}`,
        `Lore entries: ${published.loreCount}`,
        ...(published.fortuneCount > 0 ? [`fortunes: ${published.fortuneCount}`] : []),
      ].join(', '),
    })), { concurrency: 'unbounded' });
    const community = workshopCounts(workshop);
    return markdownDocument({
      siteUrl,
      title: 'Daoyuan Wiki',
      canonicalPath: MARKDOWN_ROOT_PATH,
      frontmatter: [{ type: 'directory' }],
      parts: [
        'Every link below opens Markdown with a plain GET request.',
        '## Builtin editions',
        'Each edition describes one game version and is complete on its own.',
        linkList(siteUrl, editions),
        ...(community === null ? [] : [
          '## Community content',
          'Wiki entries published with Workshop packages. They belong to no game version.',
          linkList(siteUrl, [documentLink(WORKSHOP_TITLE, WORKSHOP_WIKI_PATH, community)]),
        ]),
      ],
      navigation: [
        { label: 'Reading guide', path: '/llms.txt' },
        { label: 'Markdown sitemap', path: '/sitemap.md', description: 'every entry on one page' },
      ],
    });
  }));
}

/** `/md/<version>`: what one edition publishes. */
export function renderVersionDirectory({ siteUrl, catalog, version }: VersionDirectory): Promise<MarkdownDocument> {
  return runPromise(Effect.map(readVersion(catalog, version), (published) => versionDirectory(siteUrl, version, {
    title: 'Daoyuan Wiki',
    canonicalPath: versionPath(version),
    parts: [
      linkList(siteUrl, [
        charactersLink(version, published.characters.length),
        loreLink(version, published.loreCount),
        ...(published.fortuneCount > 0 ? [fortunesLink(version, published.fortuneCount)] : []),
      ]),
      '## Lore categories',
      loreCategoryLinks(siteUrl, version, published.loreGroups),
      ...(published.fortuneCount > 0
        ? ['## Fortune categories', fortuneCategoryLinks(siteUrl, version, published.fortuneCategories)]
        : []),
    ],
    navigation: [ROOT_LINK],
  })));
}

/** `/md/<version>/characters`. */
export function renderCharacterDirectory({ siteUrl, catalog, version }: VersionDirectory): Promise<MarkdownDocument> {
  return runPromise(Effect.map(portStep(() => catalog.loadDatasetIndex(version)), ({ characters }) => versionDirectory(siteUrl, version, {
    title: 'Characters',
    canonicalPath: versionPath(version),
    parts: [
      `Characters: ${characters.length}.`,
      linkList(siteUrl, characters.map(({ name }) => documentLink(name, characterPath(version, name)))),
    ],
    navigation: [versionLink(version), ROOT_LINK],
  })));
}

type LoreGroup = Readonly<{ category: LoreCategory; entries: readonly LoreIndexEntry[] }>;

function loreCategoryLinks(siteUrl: URL, version: VersionKey, groups: readonly LoreGroup[]): string {
  return linkList(siteUrl, groups.map(({ category, entries }) => (
    documentLink(category, loreCategoryPath(version, category), entries.length.toString())
  )));
}

/** `/md/<version>/lore`: the edition's Lore categories. */
export function renderLoreDirectory({ siteUrl, catalog, version }: VersionDirectory): Promise<MarkdownDocument> {
  return runPromise(Effect.map(portStep(() => loadLoreCatalogIndex(catalog, version)), ({ groups, entries }) => versionDirectory(siteUrl, version, {
    title: 'Lore',
    canonicalPath: loreIndexPath(version),
    parts: [
      `Entries: ${entries.length}.`,
      loreCategoryLinks(siteUrl, version, groups),
    ],
    navigation: [versionLink(version), ROOT_LINK],
  })));
}

/** `/md/<version>/lore/<category>`. */
export function renderLoreCategoryDirectory({ siteUrl, version, category, entries }: Readonly<{
  siteUrl: URL;
  version: VersionKey;
}> & LoreGroup): MarkdownDocument {
  return versionDirectory(siteUrl, version, {
    title: category,
    canonicalPath: loreCategoryPath(version, category),
    parts: [
      `Entries: ${entries.length}.`,
      linkList(siteUrl, entries.map((entry) => documentLink(entry.title, loreEntryPath(version, entry)))),
    ],
    navigation: [loreLink(version), versionLink(version), ROOT_LINK],
  });
}

function fortuneCategoryLinks(siteUrl: URL, version: VersionKey, categories: readonly FortuneCategorySummary[]): string {
  return linkList(siteUrl, categories.filter(({ count }) => count > 0).map(({ id, label, count }) => (
    { label, path: fortuneCategoryMarkdownPath(version, id), description: count.toString() }
  )));
}

/** `/md/<version>/fortunes`: the edition's fortune categories. */
export function renderFortuneDirectory({ siteUrl, catalog, version }: VersionDirectory): Promise<MarkdownDocument> {
  return runPromise(Effect.map(portStep(() => catalog.loadFortuneIndex(version)), ({ categories, fortunes }) => versionDirectory(siteUrl, version, {
    title: 'Fortunes',
    canonicalPath: fortuneIndexPath(version),
    parts: [
      `Fortunes: ${fortunes.length}.`,
      fortuneCategoryLinks(siteUrl, version, categories),
    ],
    navigation: [versionLink(version), ROOT_LINK],
  })));
}

/**
 * `/md/<version>/fortunes/<category>`: every fortune of one category in full.
 * Its page shows a category as a filter, so the fortunes page stays its
 * canonical address. Null when the edition has no fortune of the category.
 */
export function renderFortuneCategory({ siteUrl, catalog, version, category }: VersionDirectory & Readonly<{
  category: FortuneCategoryId;
}>): Promise<MarkdownDocument | null> {
  return runPromise(Effect.map(portStep(() => catalog.loadFortuneIndex(version)), ({ categories, fortunes }) => {
    const summary = categories.find(({ id, count }) => id === category && count > 0);
    return summary === undefined ? null : versionDirectory(siteUrl, version, {
      title: `Fortunes: ${summary.label}`,
      canonicalPath: fortuneIndexPath(version),
      parts: [
        `Fortunes: ${summary.count}.`,
        ...fortunes.filter((fortune) => fortune.category === category).flatMap(({ id, name, spiritRoot, description }) => [
          `## ${displayFortuneName(name)}`,
          metadataList([['Fortune ID', id.toString()], ['Spirit root', spiritRoot]]),
          normalizeCatalogMarkdown(description),
        ]),
      ],
      navigation: [fortunesLink(version), versionLink(version), ROOT_LINK],
    });
  }));
}

/** A package's entries of one kind; Lore categories are headed at `heading`. */
function workshopGroupEntries(
  group: WikiWorkshopEntryGroup,
  kind: WikiEntryKind,
  heading: string,
  list: (kind: WikiEntryKind, entries: readonly WikiWorkshopEntryLink[]) => string,
): string[] {
  return [...group.sections[kind]].flatMap(([category, entries]) => [
    ...(category ? [`${heading} ${category}`] : []),
    list(kind, entries),
  ]);
}

/** What the community source publishes in words; null when it publishes nothing. */
function workshopCounts(indexes: WikiWorkshopIndexes): string | null {
  const groups = groupWorkshopEntries(indexes, WIKI_ENTRY_KINDS);
  return groups.length === 0 ? null : [
    `packages: ${groups.length}`,
    `characters: ${indexes.characters?.characters.length ?? 0}`,
    `Lore entries: ${indexes.lore?.lore.length ?? 0}`,
  ].join(', ');
}

/** A package's group on the community home, by the package's identity rather than its title. */
function packageGroupLink({ packageId, title }: WikiWorkshopPackage): MarkdownLink {
  return { label: `Package ${title}`, path: `${markdownPath(WORKSHOP_WIKI_PATH)}#${encodeURIComponent(packageId)}` };
}

/**
 * `/md/vws` with every kind, or `/md/vws/<kind>` with one: the community
 * entries by package, then by kind and Lore category. A package has a stable
 * anchor here and no document of its own.
 */
export function renderWorkshopDirectory({ siteUrl, workshop, kind }: Readonly<{
  siteUrl: URL;
  workshop: WikiWorkshopIndexes;
  kind?: WikiEntryKind;
}>): MarkdownDocument {
  const kinds = kind === undefined ? WIKI_ENTRY_KINDS : [kind];
  const groups = groupWorkshopEntries(workshop, kinds);
  const list = (entryKind: WikiEntryKind, entries: readonly WikiWorkshopEntryLink[]) => (
    linkList(siteUrl, entries.map(({ id, title }) => documentLink(title, workshopEntryPath(entryKind, id))))
  );
  return markdownDocument({
    siteUrl,
    title: kind === undefined ? WORKSHOP_TITLE : KIND_TITLE[kind],
    canonicalPath: kind === undefined ? WORKSHOP_WIKI_PATH : workshopListPath(kind),
    frontmatter: [{ type: 'directory', source: 'workshop' }],
    parts: [
      'Wiki entries published with Workshop packages. They belong to no game version.',
      ...(kind === undefined ? [linkList(siteUrl, WIKI_ENTRY_KINDS.map((entryKind) => documentLink(
        KIND_TITLE[entryKind],
        workshopListPath(entryKind),
        (entryKind === 'character' ? workshop.characters?.characters : workshop.lore?.lore)?.length.toString() ?? '0',
      )))] : []),
      ...groups.flatMap((group) => [
        `<a id="${group.packageId}"></a>`,
        `## ${group.title}`,
        metadataList([
          ['Package ID', `\`${group.packageId}\``],
          ['Workshop application', absolutePublicUrl(siteUrl, workshopPackagePagePath(group.packageId))],
        ]),
        ...kinds.flatMap((entryKind) => {
          const entries = workshopGroupEntries(group, entryKind, kind === undefined ? '####' : '###', list);
          return kind === undefined && entries.length > 0
            ? [`### ${entryKind === 'character' ? 'Characters' : 'Lore'}`, ...entries]
            : entries;
        }),
      ]),
    ],
    navigation: kind === undefined ? [ROOT_LINK] : [documentLink(WORKSHOP_TITLE, WORKSHOP_WIKI_PATH), ROOT_LINK],
  });
}

/**
 * Every entry by its canonical page, which each line links first, with its
 * Markdown beside it. Lists the given versions in order, then the Workshop
 * lists; the App passes the versions it publishes, newest first, and its
 * catalog's Workshop indexes.
 */
export function renderAgentMarkdownSitemap(
  siteUrl: URL,
  catalog: DirectoryCatalog,
  versions: readonly VersionKey[],
  workshop: WikiWorkshopIndexes,
): Promise<string> {
  const pageLink = (label: string, page: `/${string}`): MarkdownLink => (
    { label, path: page, description: `[Markdown](${markdownLinkUrl(siteUrl, markdownPath(page))})` }
  );
  return runPromise(Effect.gen(function* () {
    const sections: string[] = [
      '# Daoyuan Markdown Sitemap',
      linkList(siteUrl, [{ ...ROOT_LINK, description: 'the same documents by directory' }]),
    ];

    for (const version of versions) {
      const { characters, loreGroups, fortuneCount } = yield* readVersion(catalog, version);
      sections.push(
        `## ${version}`,
        linkList(siteUrl, [versionLink(version)]),
        '### Characters',
        linkList(siteUrl, characters.map(({ name }) => pageLink(name, characterPath(version, name)))),
        '### Lore',
        ...loreGroups.flatMap(({ category, entries }) => [
          `#### ${category}`,
          linkList(siteUrl, entries.map((entry) => pageLink(entry.title, loreEntryPath(version, entry)))),
        ]),
        ...(fortuneCount > 0 ? ['### Fortunes', linkList(siteUrl, [pageLink('Fortunes', fortuneIndexPath(version))])] : []),
      );
    }
    for (const kind of WIKI_ENTRY_KINDS) {
      const groups = groupWorkshopEntries(workshop, [kind]);
      if (groups.length === 0) continue;
      sections.push(`## ${KIND_TITLE[kind]}`, linkList(siteUrl, [pageLink(KIND_TITLE[kind], workshopListPath(kind))]));
      for (const group of groups) {
        const { packageId, title } = group;
        sections.push(
          `### ${title}`,
          linkList(siteUrl, [{
            label: kind === 'character' ? 'Package characters' : 'Package Lore',
            path: workshopListPathOfPackage(kind, packageId),
            description: packageId,
          }]),
          ...workshopGroupEntries(group, kind, '####', (entryKind, entries) => (
            linkList(siteUrl, entries.map((entry) => pageLink(entry.title, workshopEntryPath(entryKind, entry.id))))
          )),
        );
      }
    }
    return `${joinMarkdownParts(sections)}\n`;
  }));
}
