import { useCallback, useMemo } from 'react';
import type { Route } from 'next';
import { usePathname, useRouter } from 'next/navigation';
import { publicPathname } from '@daoyuan/i18n/routing';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import type { ManagedImage } from '@daoyuan/content/images';
import type { LoreCategory, LoreIndexEntry, LoreRecord } from '@daoyuan/content/lore/domain';
import {
  decodeLoreRouteSegment,
  loreCategoryPath,
  loreEntryPath,
  loreIndexPath,
  parseLoreEntrySlug,
} from '@daoyuan/content/lore/routes';
import { wikiEntrySearchKey, WORKSHOP_SEARCH_SOURCE } from '@daoyuan/content/search/keys';
import {
  buildVersionTermLinks,
  type CatalogTermLinks,
  type CharacterTermLinkSource,
  type LoreTermLinkSource,
} from '@daoyuan/content/terms/domain';
import { VERSION_LABELS, type VersionKey } from '@daoyuan/content/versioning';
import type { WikiWorkshopLoreSummary, WikiWorkshopPackage } from '@daoyuan/content/wiki-dataset';
import { builtinWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { distinctWikiEntryKeywords } from '@daoyuan/content/wiki-dataset/presentation';
import {
  parseWorkshopEntrySegment,
  WORKSHOP_LIST_PACKAGE_PARAM,
  workshopEntryPath,
  workshopListPath,
} from '@daoyuan/content/wiki-dataset/routes';
import { useCatalogSearchSession } from '@/shared/search/CatalogSearchSessionProvider';
import { navigateCatalogLocation, useCatalogLocationSearch } from '@/shared/search/SearchHighlight';
import type { CatalogSearchSession } from '@/shared/search/search-session';
import type { CatalogSearchIdentity } from '@/shared/search/search-source';
import { messages as workshopMessages } from '@/shared/workshop/messages';
import { workshopEntryTermLinks, type WorkshopEntryView } from '@/shared/workshop/workshop-entry';

/**
 * Which Lore list the Lore pages show, and everything that differs between
 * lists: a builtin version's list, whose categories and entries are routes
 * under the version, or the Workshop list of every public Workshop Lore
 * entry across packages. The Workshop list is one stored page: its category
 * and package are query parameters the browser reads, so choosing one there
 * changes the URL without a request. A Workshop entry page shows the list
 * beside the entry, as a builtin entry route does.
 */

type BuiltinLoreSource = Readonly<{ kind: 'builtin'; version: VersionKey }>;

/**
 * The Workshop list with the packages it names, narrowed to one of them when
 * `packageId` is set. The server names it without a package.
 */
export type WorkshopLoreSource = Readonly<{
  kind: 'workshop';
  packages: readonly WikiWorkshopPackage[];
  packageId?: string;
}>;

export type LoreSource = BuiltinLoreSource | WorkshopLoreSource;

/**
 * The entry a Lore entry page and Modal show: a builtin version's record,
 * whose body links the version's entries and characters, or a Workshop Lore
 * document with the package that publishes it, whose body links the
 * package's other entries.
 */
export type LoreEntrySource =
  | Readonly<{ kind: 'builtin'; version: VersionKey; entry: LoreRecord }>
  | Readonly<{ kind: 'workshop'; workshop: WorkshopEntryView<'lore'> }>;

/** An entry in the builtin record's terms. */
type LoreEntryView = Readonly<{
  /** The entry's ID in its list, which the directory and the list's neighbours match. */
  id: LoreListEntry['id'];
  /** Per-entry state of the Modal starts over when it changes. */
  stateKey: string;
  title: string;
  category: string;
  keys: readonly string[];
  /** The authored Markdown body. */
  body: string;
  images: readonly ManagedImage[];
}>;

/** A Workshop Lore summary as the Lore pages show it; its aliases are its keys. */
export type WorkshopLoreEntry = Readonly<Omit<WikiWorkshopLoreSummary, 'aliases'> & { keys: readonly string[] }>;

export type LoreListEntry = LoreIndexEntry | WorkshopLoreEntry;

export type LoreListGroup<Entry extends LoreListEntry = LoreListEntry> = Readonly<{
  category: string;
  count: number;
  entries: readonly Entry[];
}>;

/** The Lore pages' Workshop source and its entries by category. */
export type WorkshopLoreList = Readonly<{
  source: WorkshopLoreSource;
  groups: readonly LoreListGroup<WorkshopLoreEntry>[];
}>;

/**
 * The Workshop list a Workshop Lore entry page loads in the browser, with the
 * Workshop search session the server pinned for it; null without a Workshop search.
 */
export type WorkshopLoreDirectory = WorkshopLoreList & Readonly<{ searchSession: CatalogSearchSession | null }>;

/**
 * Where the reader is in a list: a builtin route's category and entry, the
 * Workshop list's category, or a Workshop entry route's entry and its category.
 */
export type LoreLocation = Readonly<{ category?: string; entryId?: LoreListEntry['id']; entryTitle?: string }>;

/** The query parameter of the Workshop list's category. */
const WORKSHOP_LORE_CATEGORY_PARAM = 'category';

export function builtinLoreSource(version: VersionKey): LoreSource {
  return { kind: 'builtin', version };
}

/** Whether an entry is a Workshop one: only Workshop entries name a package. */
export function isWorkshopLoreEntry<Entry extends object>(
  entry: Entry,
): entry is Extract<Entry, Pick<WorkshopLoreEntry, 'packageId'>> {
  return 'packageId' in entry;
}

/** The source's name where builtin pages name their version. */
export function useLoreSourceLabel(source: LoreSource | LoreEntrySource): string {
  const t = useTranslations(workshopMessages);
  return source.kind === 'builtin' ? VERSION_LABELS[source.version] : t('workshopSource');
}

/**
 * An entry as its page and Modal show it. A Workshop entry's keys are its
 * aliases, as on its list, then the keywords that say more than its title
 * and aliases.
 */
export function loreEntryView(source: LoreEntrySource): LoreEntryView {
  if (source.kind === 'builtin') {
    const { version, entry } = source;
    return {
      id: entry.id,
      stateKey: `${version}:${entry.id}`,
      title: entry.title,
      category: entry.category,
      keys: entry.keys,
      body: entry.rawText,
      images: entry.images,
    };
  }
  const { document } = source.workshop;
  return {
    id: document.id,
    stateKey: document.id,
    title: document.title,
    category: document.category,
    keys: [...document.aliases, ...distinctWikiEntryKeywords(document)],
    body: document.body,
    images: document.images,
  };
}

/** An entry's own page: a builtin entry's under its version, a Workshop entry's by its ID. */
export function loreEntrySourcePath(source: LoreEntrySource): string {
  return source.kind === 'builtin'
    ? loreEntryPath(source.version, source.entry)
    : workshopEntryPath('lore', source.workshop.document.id);
}

/** The list's overview: the builtin index route, or the Workshop list in its package. */
export function loreIndexHref(source: LoreSource): string {
  return source.kind === 'builtin' ? loreIndexPath(source.version) : workshopLoreHref(source.packageId);
}

/** A builtin source lists only categories of its version's closed domain. */
export function loreCategoryHref(source: LoreSource, category: string): string {
  return source.kind === 'builtin'
    ? loreCategoryPath(source.version, category as LoreCategory)
    : workshopLoreHref(source.packageId, category);
}

/** A Workshop entry's route is its ID alone; a builtin entry's lies under its source's version. */
export function loreEntryHref(
  source: LoreSource | LoreEntrySource,
  entry: Pick<LoreIndexEntry, 'id' | 'category' | 'title'> | Pick<WorkshopLoreEntry, 'id' | 'packageId'>,
): string {
  return isWorkshopLoreEntry(entry)
    ? workshopEntryPath('lore', entry.id)
    : loreEntryPath((source as Extract<LoreSource | LoreEntrySource, { kind: 'builtin' }>).version, entry);
}

/**
 * What a body links: a builtin entry's version's Lore and characters, or the
 * other Lore entries and characters of a Workshop entry's package.
 */
export function loreEntryTermLinks(
  source: LoreEntrySource,
  version: Readonly<{ characters: readonly CharacterTermLinkSource[]; lore: readonly LoreTermLinkSource[] }>,
): CatalogTermLinks {
  return source.kind === 'builtin'
    ? buildVersionTermLinks(source.version, version)
    : workshopEntryTermLinks(source.workshop);
}

function workshopLoreHref(packageId?: string, category?: string): string {
  const params = new URLSearchParams();
  if (packageId !== undefined) params.set(WORKSHOP_LIST_PACKAGE_PARAM, packageId);
  if (category !== undefined) params.set(WORKSHOP_LORE_CATEGORY_PARAM, category);
  const query = params.toString();
  return query ? `${workshopListPath('lore')}?${query}` : workshopListPath('lore');
}

/** The title of a Workshop entry's package, which its card names as its provenance. */
export function workshopLorePackageTitle(source: LoreSource, entry: WorkshopLoreEntry): string | undefined {
  return source.kind === 'workshop'
    ? source.packages.find(({ packageId }) => packageId === entry.packageId)?.title
    : undefined;
}

/** Whether a link stays on the pages the Lore shell frames: the version's Lore routes, or the Workshop list and entry pages. */
export function isLoreShellPath(source: LoreSource, pathname: string): boolean {
  if (source.kind === 'workshop') return pathname === workshopListPath('lore') || workshopLoreEntryIdOf(pathname) !== null;
  const indexPath = loreIndexPath(source.version);
  return pathname === indexPath || pathname.startsWith(`${indexPath}/`);
}

/** The Workshop entry route's entry ID; null on every other path. */
function workshopLoreEntryIdOf(pathname: string): string | null {
  const listPath = workshopListPath('lore');
  return pathname.startsWith(`${listPath}/`)
    ? parseWorkshopEntrySegment(pathname.slice(listPath.length + 1))
    : null;
}

/**
 * Opens a Workshop list href at the top of the page, as a new history entry
 * or in place of the current one: on the list page without a request, from
 * a Workshop entry page as a route change.
 */
export function useOpenWorkshopLoreHref(): (href: string, history: 'push' | 'replace') => void {
  const router = useRouter();
  const { localizeHref } = useLocale();
  const pathname = publicPathname(usePathname() ?? '');
  return useCallback((href, history) => {
    const target = localizeHref(href);
    if (pathname !== workshopListPath('lore')) {
      router[history](target as Route);
      return;
    }
    navigateCatalogLocation(target, history);
    window.scrollTo({ top: 0 });
  }, [localizeHref, pathname, router]);
}

/** The entries of the source's package; a builtin list and an unnarrowed Workshop list keep every entry. */
export function listedLoreGroups(source: LoreSource, groups: readonly LoreListGroup[]): readonly LoreListGroup[] {
  if (source.kind === 'builtin' || source.packageId === undefined) return groups;
  const { packageId } = source;
  return groups.flatMap((group) => {
    const entries = group.entries.filter((entry) => isWorkshopLoreEntry(entry) && entry.packageId === packageId);
    return entries.length > 0 ? [{ ...group, count: entries.length, entries }] : [];
  });
}

/**
 * The Workshop list as the browser shows it: narrowed to the package that
 * `?package=` names. A package the list does not name is ignored, and the
 * server, which renders every query alike, renders the whole list.
 */
export function useWorkshopLoreSource(source: WorkshopLoreSource): WorkshopLoreSource {
  const linked = new URLSearchParams(useCatalogLocationSearch()).get(WORKSHOP_LIST_PACKAGE_PARAM);
  const packageId = source.packages.find((candidate) => candidate.packageId === linked)?.packageId;
  return useMemo(
    () => (packageId === undefined ? source : { ...source, packageId }),
    [packageId, source],
  );
}

/**
 * The current category and entry: a builtin list's from its route, a
 * Workshop entry route's from its entry in `groups`, the Workshop list's from
 * `?category=` when one of `groups` is that category.
 */
export function useLoreLocation(source: LoreSource, groups: readonly LoreListGroup[], entryTitle?: string): LoreLocation {
  const pathname = publicPathname(usePathname() ?? '');
  const locationSearch = useCatalogLocationSearch();
  if (source.kind === 'builtin') return currentLoreRoute(pathname);
  const entryId = workshopLoreEntryIdOf(pathname);
  if (entryId !== null) {
    const category = groups.find((group) => group.entries.some((entry) => entry.id === entryId))?.category;
    return { category, entryId, entryTitle };
  }
  const linked = new URLSearchParams(locationSearch).get(WORKSHOP_LORE_CATEGORY_PARAM);
  const category = groups.find((group) => group.category === linked)?.category;
  return category === undefined ? {} : { category };
}

function currentLoreRoute(pathname: string): LoreLocation {
  const segments = pathname.split('/').filter(Boolean);
  if (segments[1] !== 'lore') return {};

  const rawCategory = segments[2];
  const category = rawCategory ? decodeLoreRouteSegment(rawCategory) : undefined;
  const rawEntry = segments[3];
  const entry = rawEntry ? parseLoreEntrySlug(rawEntry) : null;

  return {
    category,
    entryId: entry?.id,
    entryTitle: entry?.title,
  };
}

/**
 * Whether the list offers search: a builtin version always publishes its
 * search, while a catalog may publish Workshop Lore without one.
 */
export function useLoreSearchAvailable(source: LoreSource): boolean {
  const workshopSession = useCatalogSearchSession(WORKSHOP_SEARCH_SOURCE);
  return source.kind === 'builtin' || workshopSession !== null;
}

/** The search resources a list searches. */
export function loreSearchIdentity(source: LoreSource): CatalogSearchIdentity {
  return {
    sourceVersion: source.kind === 'builtin' ? source.version : WORKSHOP_SEARCH_SOURCE,
    scope: 'lore',
  };
}

/** An entry's search document key; a builtin entry's Wiki ID derives from its Lore number. */
export function loreEntrySearchKey(entry: LoreListEntry): string {
  return wikiEntrySearchKey('lore', isWorkshopLoreEntry(entry) ? entry.id : builtinWikiEntryId(entry.id));
}
