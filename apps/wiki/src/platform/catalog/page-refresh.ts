import 'server-only';

import {
  wikiDatasetEntryReleases,
  type WikiDatasetEntrySummary,
} from '@daoyuan/content/wiki-dataset';
import { WIKI_ENTRY_KINDS, wikiEntryReferenceKey, type WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import {
  workshopEntryEditionPath,
  workshopEntryEmbedPath,
  workshopEntryPath,
  workshopListPath,
  WORKSHOP_WIKI_PATH,
} from '@daoyuan/content/wiki-dataset/routes';
import { MARKDOWN_ROOT_PATH } from '@daoyuan/publishing/paths';
import type { PinnedWikiCatalog, PinnedWikiDataset, WikiDatasetReader } from '@daoyuan/data/dataset-reader';

import { workshopCharacterNeighboursAt, workshopLoreList } from '@/features/workshop-dataset/projection';
import { listNeighbours, type ListNeighbours } from '@/shared/catalog/list-neighbours';
import { WORKSHOP_LORE_DIRECTORY_PATH } from '@/shared/workshop/lore-directory';
import * as Effect from 'effect/Effect';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import type { WikiCatalogTransition, WikiPageRefreshTarget } from './page-refresh-target';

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
  | Readonly<{ kind: 'scoped'; pages: readonly string[]; routes: readonly string[] }>;

const ALL: WikiPageRefreshPlan = Object.freeze({ kind: 'all' });

/** Both sitemaps list every published Workshop entry, and the Markdown root counts them. */
const DISCOVERY_ROUTES = ['/sitemap.xml', '/sitemap.md', MARKDOWN_ROOT_PATH] as const;

type EntryRef = Readonly<{ kind: WikiEntryKind; id: string }>;
type DatasetEntries = ReadonlyMap<string, WikiDatasetEntrySummary>;

const refKey = ({ kind, id }: EntryRef) => `${kind}\u0000${id}`;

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

/** What a citing page shows of a cited entry: its link and title. */
function citedFacts(entry: WikiDatasetEntrySummary | undefined): string | null {
  return entry === undefined ? null : JSON.stringify([entry.kind, entry.title]);
}

class PageSet {
  readonly pages = new Set<string>();
  readonly routes = new Set<string>();

  entry(kind: WikiEntryKind, id: string, summaries: readonly (WikiDatasetEntrySummary | undefined)[]): void {
    const path = workshopEntryPath(kind, id);
    this.pages.add(path);
    this.pages.add(workshopEntryEmbedPath(kind, id));
    this.pages.add(`/modal${path}`);
    for (const summary of summaries) {
      if (summary === undefined || summary.source.kind !== 'workshop') continue;
      for (const version of wikiDatasetEntryReleases(summary)) {
        this.routes.add(workshopEntryEditionPath(kind, id, version));
      }
    }
  }

  /** Only the detail page shows neighbours. Walk each ordered list once, including moves between categories. */
  changedNeighbours<Entry extends { id: string }>(
    kind: WikiEntryKind,
    before: readonly (readonly Entry[])[],
    after: readonly (readonly Entry[])[],
    neighboursAt: (entries: readonly Entry[], index: number) => ListNeighbours<unknown>,
  ): void {
    const previous = new Map<string, ListNeighbours<unknown>>();
    for (const entries of before) {
      entries.forEach(({ id }, index) => previous.set(id, neighboursAt(entries, index)));
    }
    const missing = neighboursAt([], -1);
    const compare = (id: string, neighbours: ListNeighbours<unknown>) => {
      if (JSON.stringify(previous.get(id) ?? missing) !== JSON.stringify(neighbours)) {
        this.pages.add(workshopEntryPath(kind, id));
      }
      previous.delete(id);
    };
    for (const entries of after) {
      entries.forEach(({ id }, index) => compare(id, neighboursAt(entries, index)));
    }
    for (const id of previous.keys()) compare(id, missing);
  }
}

/**
 * Adds the pages one transition changes; false when only a full refresh is
 * safe: a catalog that is no longer stored, or a builtin Dataset that
 * changed, whose pages span whole versions.
 */
const planTransition = Effect.fn('wiki.page-refresh.plan-transition')(function* (
  reader: WikiDatasetReader,
  { previous, current }: WikiCatalogTransition,
  pages: PageSet,
): Effect.fn.Return<boolean, unknown> {
  const [before, after] = yield* Effect.all([
    portStep(() => reader.catalogAt(previous)),
    portStep(() => reader.catalogAt(current)),
  ], { concurrency: 'unbounded' });
  if (before === null || after === null) return false;
  if (!sameMap(manifestsBySource(before, 'builtin'), manifestsBySource(after, 'builtin'))) return false;

  const workshopBefore = manifestsBySource(before, 'workshop');
  const workshopAfter = manifestsBySource(after, 'workshop');
  const changed = [...new Set([...workshopBefore.keys(), ...workshopAfter.keys()])]
    .filter((datasetId) => workshopBefore.get(datasetId) !== workshopAfter.get(datasetId));
  const [charactersBefore, charactersAfter, loreBefore, loreAfter] = yield* Effect.all([
    portStep(() => before.workshopCharacters()),
    portStep(() => after.workshopCharacters()),
    portStep(() => before.workshopLore()),
    portStep(() => after.workshopLore()),
  ], { concurrency: 'unbounded' });
  const charactersChanged = JSON.stringify(charactersBefore) !== JSON.stringify(charactersAfter);
  const loreDirectoryChanged = JSON.stringify(loreBefore) !== JSON.stringify(loreAfter);
  // Both lists and the Lore directory pin the Workshop search by its manifest revision.
  const searchChanged = (before.workshopSearch?.manifestRevision ?? null)
    !== (after.workshopSearch?.manifestRevision ?? null);
  if (changed.length === 0 && !charactersChanged && !loreDirectoryChanged && !searchChanged) return true;

  // The home, both lists and the discovery documents show every published Workshop entry.
  pages.pages.add(WORKSHOP_WIKI_PATH);
  for (const kind of WIKI_ENTRY_KINDS) pages.pages.add(workshopListPath(kind));
  for (const route of DISCOVERY_ROUTES) pages.routes.add(route);

  // An entry page shows its Dataset's other entries and title, so every
  // entry a changed Dataset had or has is stale.
  const citedChanged = new Set<string>();
  for (const datasetId of changed) {
    const [entriesBefore, entriesAfter] = yield* Effect.all([
      Effect.map(portStep(() => before.dataset(datasetId)), entriesOf),
      Effect.map(portStep(() => after.dataset(datasetId)), entriesOf),
    ], { concurrency: 'unbounded' });
    for (const key of new Set([...entriesBefore.keys(), ...entriesAfter.keys()])) {
      const [summaryBefore, summaryAfter] = [entriesBefore.get(key), entriesAfter.get(key)];
      const { kind, id } = (summaryAfter ?? summaryBefore)!;
      pages.entry(kind, id, [summaryBefore, summaryAfter]);
      if (citedFacts(summaryBefore) !== citedFacts(summaryAfter)) citedChanged.add(wikiEntryReferenceKey({ datasetId, id }));
    }
  }

  // A Lore entry's page loads the Workshop Lore directory and search session
  // from one route, and renders its neighbours in its category itself; its
  // embed and Modal transport render the entry alone.
  if (loreDirectoryChanged || searchChanged) pages.routes.add(WORKSHOP_LORE_DIRECTORY_PATH);
  if (loreDirectoryChanged) {
    pages.changedNeighbours('lore',
      workshopLoreList(loreBefore).groups.map(({ entries }) => entries),
      workshopLoreList(loreAfter).groups.map(({ entries }) => entries),
      listNeighbours,
    );
  }

  // A character's page links its neighbours in the character index by title;
  // its embed and Modal transport do not.
  if (charactersChanged) {
    pages.changedNeighbours('character', [charactersBefore?.characters ?? []], [charactersAfter?.characters ?? []], workshopCharacterNeighboursAt);
  }

  // A page of another Dataset names the entries it cites by title. Its
  // Dataset is unchanged, so the new catalog's index lists its citations.
  if (citedChanged.size > 0) {
    const citations = yield* portStep(() => after.workshopCitations());
    if (citations === null) return false;
    const manifests = new Map<string, Promise<PinnedWikiDataset | null>>();
    const citers = citations.cited
      .filter(({ datasetId, id }) => citedChanged.has(wikiEntryReferenceKey({ datasetId, id })))
      .flatMap(({ citedBy }) => citedBy)
      .filter(({ datasetId }) => !changed.includes(datasetId));
    yield* Effect.forEach(citers, ({ datasetId, id, kind, version }) => Effect.gen(function* () {
      // An edition that cites renders only its own release response.
      if (version !== undefined) {
        pages.routes.add(workshopEntryEditionPath(kind, id, version));
        return;
      }
      if (!manifests.has(datasetId)) manifests.set(datasetId, after.dataset(datasetId));
      const manifest = manifests.get(datasetId)!;
      const summary = (yield* portStep(() => manifest))?.entries.find((entry) => entry.id === id && entry.kind === kind);
      pages.entry(kind, id, [summary]);
    }), { concurrency: 'unbounded', discard: true });
  }
  return true;
});

/**
 * The pages to purge for a refresh target. A target whose catalogs cannot be
 * read plans a full refresh, which is always safe: a purge only makes the
 * next request render again. `onFallback` hears why a scoped target fell back,
 * and `readFailureKind` tells it a bug from a catalog that cannot be read.
 */
export function planWikiPageRefresh(
  reader: WikiDatasetReader,
  target: WikiPageRefreshTarget,
  onFallback: (error: unknown) => void = () => undefined,
): Promise<WikiPageRefreshPlan> {
  return runPromise(Effect.gen(function* () {
    if (target.kind === 'all') return ALL;
    const pages = new PageSet();
    const scoped = yield* Effect.gen(function* () {
      for (const transition of target.transitions) {
        if (!(yield* planTransition(reader, transition, pages))) return false;
      }
      return true;
    }).pipe(
      failWithRecordedDefects,
      Effect.catch((error) => Effect.sync(() => {
        onFallback(error);
        return false;
      })),
    );
    if (!scoped) return ALL;
    return { kind: 'scoped', pages: [...pages.pages].sort(), routes: [...pages.routes].sort() };
  }));
}
