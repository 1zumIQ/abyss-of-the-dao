import { useMemo } from 'react';
import { usePathname } from 'next/navigation';
import { publicPathname } from '@daoyuan/i18n/routing';
import { useTranslations } from '@daoyuan/i18n/react';
import type { ManagedImage } from '@daoyuan/content/images';
import type { LoreCategory, LoreIndexEntry, LoreRecord } from '@daoyuan/content/lore/domain';
import {
  decodeLorePathSegment,
  loreCategoryPath,
  loreEntryPath,
  loreIndexPath,
  parseLoreEntrySlug,
} from '@daoyuan/content/lore/routes';
import { wikiEntrySearchKey } from '@daoyuan/content/search';
import { VERSION_LABELS, type VersionKey } from '@daoyuan/content/versioning';
import { builtinWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import {
  distinctWikiEntryKeywords,
  wikiEntryBodyWithoutTitleHeadings,
} from '@daoyuan/content/wiki-dataset/presentation';
import {
  WORKSHOP_LIST_PACKAGE_PARAM,
  workshopEntryPath,
  workshopListPath,
} from '@daoyuan/content/wiki-dataset/routes';
import { WORKSHOP_SEARCH_SOURCE } from '@daoyuan/content/workshop-search';
import { useCatalogSearchSession } from '@/shared/search/CatalogSearchSessionProvider';
import { navigateCatalogLocation, useCatalogLocationSearch } from '@/shared/search/SearchHighlight';
import type { CatalogSearchIdentity } from '@/shared/search/search-source';
import { messages as workshopMessages } from '@/shared/workshop/messages';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';

/**
 * Which Lore list the Lore pages show, and everything that differs between
 * lists: a builtin version's list, whose categories and entries are routes
 * under the version, or the Workshop list of every public Workshop Lore
 * entry across packages. The Workshop list is one stored page: its category
 * and package are query parameters the browser reads, so choosing one
 * changes the URL without a request.
 */

type WorkshopLorePackage = Readonly<{ packageId: string; title: string }>;

type BuiltinLoreSource = Readonly<{ kind: 'builtin'; version: VersionKey }>;

/**
 * The Workshop list with the packages it names, narrowed to one of them when
 * `packageId` is set. The server names it without a package.
 */
export type WorkshopLoreSource = Readonly<{
  kind: 'workshop';
  packages: readonly WorkshopLorePackage[];
  packageId?: string;
}>;

export type LoreSource = BuiltinLoreSource | WorkshopLoreSource;

/**
 * The entry a Lore entry page and Modal show: a builtin version's record,
 * whose body links the version's entries and characters, or a Workshop Lore
 * document with the package that publishes it, which links no terms.
 */
export type LoreEntrySource =
  | Readonly<{ kind: 'builtin'; version: VersionKey; entry: LoreRecord }>
  | Readonly<{ kind: 'workshop'; workshop: WorkshopEntryView<'lore'> }>;

/** An entry in the builtin record's terms. */
type LoreEntryView = Readonly<{
  /** Per-entry state of the Modal starts over when it changes. */
  stateKey: string;
  title: string;
  category: string;
  keys: readonly string[];
  /** The Markdown body, which never repeats the title the page and Modal head it with. */
  body: string;
  images: readonly ManagedImage[];
}>;

/** A Workshop Lore summary as the Lore pages show it; its aliases are its keys. */
export type WorkshopLoreEntry = Readonly<{
  id: string;
  packageId: string;
  category: string;
  title: string;
  keys: readonly string[];
}>;

export type LoreListEntry = LoreIndexEntry | WorkshopLoreEntry;

export type LoreListGroup<Entry extends LoreListEntry = LoreListEntry> = Readonly<{
  category: string;
  count: number;
  entries: readonly Entry[];
}>;

/** Where the reader is in a list: a builtin route's category and entry, or the Workshop list's category. */
type LoreLocation = Readonly<{ category?: string; entryId?: number }>;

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
    stateKey: document.id,
    title: document.title,
    category: document.category,
    keys: [...document.aliases, ...distinctWikiEntryKeywords(document)],
    body: wikiEntryBodyWithoutTitleHeadings(document.body, document.title),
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
  source: LoreSource,
  entry: Pick<LoreIndexEntry, 'id' | 'category' | 'title'> | Pick<WorkshopLoreEntry, 'id' | 'packageId'>,
): string {
  return isWorkshopLoreEntry(entry)
    ? workshopEntryPath('lore', entry.id)
    : loreEntryPath((source as BuiltinLoreSource).version, entry);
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

/** Whether a link stays on the pages the Lore shell frames: the version's Lore routes, or the one Workshop list page. */
export function isLoreShellPath(source: LoreSource, pathname: string): boolean {
  if (source.kind === 'workshop') return pathname === workshopListPath('lore');
  const indexPath = loreIndexPath(source.version);
  return pathname === indexPath || pathname.startsWith(`${indexPath}/`);
}

/** Opens a Workshop list href at the top of the page, as a new history entry or in place of the current one. */
export function openWorkshopLoreHref(href: string, history: 'push' | 'replace'): void {
  navigateCatalogLocation(href, history);
  window.scrollTo({ top: 0 });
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
 * The current category and entry: a builtin list's from its route, the
 * Workshop list's from `?category=` when one of `groups` is that category.
 */
export function useLoreLocation(source: LoreSource, groups: readonly LoreListGroup[]): LoreLocation {
  const pathname = publicPathname(usePathname() ?? '');
  const locationSearch = useCatalogLocationSearch();
  if (source.kind === 'builtin') return currentLoreRoute(pathname);
  const linked = new URLSearchParams(locationSearch).get(WORKSHOP_LORE_CATEGORY_PARAM);
  const category = groups.find((group) => group.category === linked)?.category;
  return category === undefined ? {} : { category };
}

function currentLoreRoute(pathname: string): LoreLocation {
  const segments = pathname.split('/').filter(Boolean);
  if (segments[1] !== 'lore') return {};

  const rawCategory = segments[2];
  const category = rawCategory ? decodeLorePathSegment(rawCategory) : undefined;
  const rawEntry = segments[3];
  const entry = rawEntry ? parseLoreEntrySlug(rawEntry) : null;

  return {
    category,
    entryId: entry?.id,
  };
}

/** Whether a public pathname is a builtin Lore entry route; the Workshop list has none under the shell. */
export function isLoreEntryRoute(source: LoreSource, pathname: string): boolean {
  if (source.kind === 'workshop') return false;
  const segments = pathname.split('/').filter(Boolean);
  return segments[1] === 'lore' && Boolean(segments[3]);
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
