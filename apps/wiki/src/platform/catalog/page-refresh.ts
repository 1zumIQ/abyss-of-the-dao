import 'server-only';

import {
  wikiEntryCitations,
  type WikiDatasetEntrySummary,
  type WikiEntryKind,
  type WikiWorkshopCharacterIndex,
} from '@daoyuan/content/wiki-dataset';
import { WIKI_ENTRY_KINDS } from '@daoyuan/content/wiki-dataset/identity';
import {
  workshopEntryEditionPath,
  workshopEntryEmbedPath,
  workshopEntryPath,
  workshopListPath,
} from '@daoyuan/content/wiki-dataset/routes';
import type { PinnedWikiCatalog, PinnedWikiDataset, WikiDatasetReader } from '@daoyuan/data/dataset-reader';

import { listNeighbours } from '@/shared/catalog/list-neighbours';

import { WIKI_CATALOG_PIN_CACHE_TAG, type WikiCatalogTransition, type WikiPageRefreshTarget } from './page-refresh-target';

/**
 * Which stored pages a catalog change makes stale. The catalog pointer
 * Durable Object asks for a refresh after every advance; this module turns
 * the transitions it has not refreshed yet into the pages to purge. Pages
 * render from the catalog only, so a page the transitions cannot change
 * keeps its stored copy. See "Page refresh" in
 * docs/architecture/wiki-datasets-and-workshop-publishing.md.
 */

/**
 * `pages` are public page paths without a locale; their stored copies carry
 * each locale's internal path as a tag. `routes` are route handler paths,
 * which have no locale.
 */
export type WikiPageRefreshPlan =
  | Readonly<{ kind: 'all' }>
  | Readonly<{ kind: 'scoped'; pages: readonly string[]; routes: readonly string[]; tags: readonly string[] }>;

const ALL: WikiPageRefreshPlan = Object.freeze({ kind: 'all' });

/** Both sitemaps list every published Workshop package and entry. */
const SITEMAP_ROUTES = ['/sitemap.xml', '/sitemap.md'] as const;

type EntryRef = Readonly<{ kind: WikiEntryKind; id: string }>;
type DatasetEntries = ReadonlyMap<string, WikiDatasetEntrySummary>;

const refKey = ({ kind, id }: EntryRef) => `${kind}\u0000${id}`;
const citedKey = (datasetId: string, id: string) => `${datasetId}\u0000${id}`;

function entriesOf(dataset: PinnedWikiDataset | null): DatasetEntries {
  return new Map(dataset?.entries.map((entry) => [refKey(entry), entry]));
}

function manifestsBySource(catalog: PinnedWikiCatalog, source: 'builtin' | 'workshop'): Map<string, string> {
  return new Map(catalog.datasets.filter((dataset) => dataset.source === source)
    .map(({ datasetId, manifest }) => [datasetId, manifest]));
}

function sameMap(left: ReadonlyMap<string, string>, right: ReadonlyMap<string, string>): boolean {
  return left.size === right.size && [...left].every(([key, value]) => right.get(key) === value);
}

/** What a character page shows of its neighbours in the character index: their links and titles. */
function neighbourFacts(index: WikiWorkshopCharacterIndex | null, id: string): string {
  const characters = index?.characters ?? [];
  const { previous, next } = listNeighbours(characters, characters.findIndex((character) => character.id === id));
  return JSON.stringify([previous?.id, previous?.title, next?.id, next?.title]);
}

/** What a citing page shows of a cited entry: its link and title. */
function citedFacts(entry: WikiDatasetEntrySummary | undefined): string | null {
  return entry === undefined ? null : JSON.stringify([entry.kind, entry.title]);
}

class PageSet {
  readonly pages = new Set<string>();
  readonly routes = new Set<string>();
  readonly tags = new Set<string>();

  entry(kind: WikiEntryKind, id: string, summaries: readonly (WikiDatasetEntrySummary | undefined)[]): void {
    const path = workshopEntryPath(kind, id);
    this.pages.add(path);
    this.pages.add(workshopEntryEmbedPath(kind, id));
    this.pages.add(`/modal${path}`);
    for (const summary of summaries) {
      if (summary === undefined || summary.source.kind !== 'workshop') continue;
      for (const version of [summary.source.version, ...(summary.editions ?? []).map(({ source }) => source.version)]) {
        this.routes.add(workshopEntryEditionPath(kind, id, version));
      }
    }
  }
}

/**
 * Adds the pages one transition changes; false when only a full refresh is
 * safe: a catalog that is no longer stored, or a builtin Dataset that
 * changed, whose pages span whole versions.
 */
async function planTransition(
  reader: WikiDatasetReader,
  { previous, current }: WikiCatalogTransition,
  pages: PageSet,
): Promise<boolean> {
  const [before, after] = await Promise.all([reader.catalogAt(previous), reader.catalogAt(current)]);
  if (before === null || after === null) return false;
  if (!sameMap(manifestsBySource(before, 'builtin'), manifestsBySource(after, 'builtin'))) return false;
  if (previous !== current) pages.tags.add(WIKI_CATALOG_PIN_CACHE_TAG);

  const workshopBefore = manifestsBySource(before, 'workshop');
  const workshopAfter = manifestsBySource(after, 'workshop');
  const changed = [...new Set([...workshopBefore.keys(), ...workshopAfter.keys()])]
    .filter((datasetId) => workshopBefore.get(datasetId) !== workshopAfter.get(datasetId));
  const [charactersBefore, charactersAfter, loreBefore, loreAfter] = await Promise.all([
    before.workshopCharacters(),
    after.workshopCharacters(),
    before.workshopLore(),
    after.workshopLore(),
  ]);
  const charactersChanged = JSON.stringify(charactersBefore) !== JSON.stringify(charactersAfter);
  // The search session pins the whole catalog, even when the index bytes are unchanged.
  const searchPinChanged = previous !== current && (before.workshopSearch !== null || after.workshopSearch !== null);
  const loreChanged = JSON.stringify(loreBefore) !== JSON.stringify(loreAfter) || searchPinChanged;
  if (changed.length === 0 && !charactersChanged && !loreChanged) return true;

  // Both lists and both sitemaps show every published Workshop entry.
  for (const kind of WIKI_ENTRY_KINDS) pages.pages.add(workshopListPath(kind));
  for (const route of SITEMAP_ROUTES) pages.routes.add(route);

  // An entry page shows its Dataset's other entries and title, so every
  // entry a changed Dataset had or has is stale.
  const citedChanged = new Set<string>();
  for (const datasetId of changed) {
    const [entriesBefore, entriesAfter] = await Promise.all([
      before.dataset(datasetId).then(entriesOf),
      after.dataset(datasetId).then(entriesOf),
    ]);
    for (const key of new Set([...entriesBefore.keys(), ...entriesAfter.keys()])) {
      const [summaryBefore, summaryAfter] = [entriesBefore.get(key), entriesAfter.get(key)];
      const { kind, id } = (summaryAfter ?? summaryBefore)!;
      pages.entry(kind, id, [summaryBefore, summaryAfter]);
      if (citedFacts(summaryBefore) !== citedFacts(summaryAfter)) citedChanged.add(citedKey(datasetId, id));
    }
  }

  // A Lore entry page renders beside the whole Workshop Lore directory and its search.
  if (loreChanged) {
    for (const { id } of [...loreBefore?.lore ?? [], ...loreAfter?.lore ?? []]) pages.entry('lore', id, []);
  }

  // A character page links its neighbours in the character index by title.
  if (charactersChanged) {
    for (const { id } of [...charactersBefore?.characters ?? [], ...charactersAfter?.characters ?? []]) {
      if (neighbourFacts(charactersBefore, id) !== neighbourFacts(charactersAfter, id)) pages.entry('character', id, []);
    }
  }

  // A page of another Dataset names the entries it cites by title.
  if (citedChanged.size > 0) {
    const unchanged = [...workshopAfter.keys()].filter((datasetId) => !changed.includes(datasetId));
    await Promise.all(unchanged.map(async (datasetId) => {
      const dataset = await after.dataset(datasetId);
      if (dataset === null) return;
      const citesChangedEntry = (document: Awaited<ReturnType<PinnedWikiDataset['entry']>>) =>
        document !== null && wikiEntryCitations(document)
          .some((citation) => citedChanged.has(citedKey(citation.datasetId, citation.id)));
      await Promise.all(dataset.entries.map(async (summary) => {
        const { kind, id } = summary;
        if (citesChangedEntry(await dataset.entry(id, kind))) {
          pages.entry(kind, id, [summary]);
          return;
        }
        await Promise.all((summary.editions ?? []).map(async ({ source: { version } }) => {
          if (citesChangedEntry(await dataset.entryEdition(id, kind, version))) {
            pages.routes.add(workshopEntryEditionPath(kind, id, version));
          }
        }));
      }));
    }));
  }
  return true;
}

/**
 * The pages to purge for a refresh target. A target whose catalogs cannot be
 * read plans a full refresh, which is always safe: a purge only makes the
 * next request render again. `onFallback` hears why a scoped target fell back.
 */
export async function planWikiPageRefresh(
  reader: WikiDatasetReader,
  target: WikiPageRefreshTarget,
  onFallback: (error: unknown) => void = () => undefined,
): Promise<WikiPageRefreshPlan> {
  if (target.kind === 'all') return ALL;
  const pages = new PageSet();
  try {
    for (const transition of target.transitions) {
      if (!await planTransition(reader, transition, pages)) return ALL;
    }
  } catch (error) {
    onFallback(error);
    return ALL;
  }
  return { kind: 'scoped', pages: [...pages.pages].sort(), routes: [...pages.routes].sort(), tags: [...pages.tags].sort() };
}
