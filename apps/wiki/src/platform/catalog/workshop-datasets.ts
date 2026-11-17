import 'server-only';

import { notFound } from 'next/navigation';
import {
  wikiDatasetKeys,
  wikiEntryCitations,
  type WikiDatasetEntrySummary,
  type WikiDatasetPresentation,
  type WikiEntryDocument,
  type WikiWorkshopCharacterIndex,
  type WikiWorkshopLoreIndex,
} from '@daoyuan/content/wiki-dataset';
import { workshopWikiDatasetId, type WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { parseWorkshopEntrySegment } from '@daoyuan/content/wiki-dataset/routes';
import {
  WikiDatasetUnavailableError,
  type PinnedWikiCatalog,
  type PinnedWikiDataset,
  type WikiDatasetReader,
} from '@daoyuan/data/dataset-reader';

import { notFoundOutsideRouteDomain } from './response-cache';

/** A Workshop package as an entry page names it: the presentation of the entry's Dataset. */
type WorkshopPackage = Readonly<{ packageId: string; title: string }>;

export type WorkshopEntry<Kind extends WikiEntryKind = WikiEntryKind> = Readonly<{
  workshopPackage: WorkshopPackage;
  document: Extract<WikiEntryDocument, { kind: Kind }>;
  /** Every entry of the package, in its Dataset manifest's order. */
  packageEntries: readonly WikiDatasetEntrySummary[];
  /**
   * The entries the document cites that the catalog shows now, each with the
   * Dataset that shows it. A cited entry the catalog no longer lists is left
   * out: a citation names no revision and links to what the Wiki shows.
   */
  citedEntries: readonly WorkshopCitedEntry[];
  /**
   * The versions of the package releases the catalog publishes a document of
   * this entry from, newest first: its own source, then its editions'.
   */
  releases: readonly string[];
}>;

export type WorkshopCitedEntry = Readonly<{
  presentation: WikiDatasetPresentation;
  summary: WikiDatasetEntrySummary;
}>;

/** The catalog's index of every public Workshop entry of a kind. */
type WorkshopIndex<Kind extends WikiEntryKind> = Readonly<{
  character: WikiWorkshopCharacterIndex;
  lore: WikiWorkshopLoreIndex;
}>[Kind];

/**
 * Workshop content of the request's pinned catalog. Every read resolves the
 * catalog, so a caller above every Suspense boundary fails unusable published
 * bytes with the reader's retryable error. A detail reads its Dataset
 * manifest, whose membership decides: an entry the manifest no longer lists
 * is gone. A list reads the catalog's index of its kind.
 */
export type WorkshopDatasets = Readonly<{
  /**
   * The entry a detail route names, with its package: a 404 that is never
   * stored on deployment assets or for a segment that is no entry UUID, a
   * stored 404 for an entry the catalog does not publish as this kind.
   */
  requireEntry<Kind extends WikiEntryKind>(rawSegment: string, kind: Kind): Promise<WorkshopEntry<Kind>>;
  /**
   * The entry as an earlier release of its package had it: the same read
   * over the edition the entry's summary lists for that release's version,
   * and a stored 404 where it lists none.
   */
  requireEntryEdition<Kind extends WikiEntryKind>(
    rawSegment: string,
    kind: Kind,
    version: string,
  ): Promise<WorkshopEntry<Kind>>;
  /** The same read for metadata: null wherever `requireEntry` answers 404. */
  findEntry<Kind extends WikiEntryKind>(rawSegment: string, kind: Kind): Promise<WorkshopEntry<Kind> | null>;
  /**
   * The index a list route shows: null when the catalog publishes no entry of
   * this kind, a 404 that is never stored on deployment assets.
   */
  requireIndex<Kind extends WikiEntryKind>(kind: Kind): Promise<WorkshopIndex<Kind> | null>;
  /** The same read for sitemaps: null as well on deployment assets. */
  findIndex<Kind extends WikiEntryKind>(kind: Kind): Promise<WorkshopIndex<Kind> | null>;
}>;

function packageOf(dataset: PinnedWikiDataset): WorkshopPackage {
  const { presentation } = dataset;
  if (presentation.kind !== 'workshop' || workshopWikiDatasetId(presentation.packageId) !== dataset.datasetId) {
    const key = wikiDatasetKeys.dataset(dataset.manifestRevision);
    throw new WikiDatasetUnavailableError(`${key} is not the Workshop Dataset ${dataset.datasetId}`, { key });
  }
  return Object.freeze({ packageId: presentation.packageId, title: presentation.title });
}

function indexOf<Kind extends WikiEntryKind>(catalog: PinnedWikiCatalog, kind: Kind): Promise<WorkshopIndex<Kind> | null> {
  return (kind === 'character' ? catalog.workshopCharacters() : catalog.workshopLore()) as Promise<WorkshopIndex<Kind> | null>;
}

/** A route segment outside every domain the deployment publishes, or a read of the catalog. */
const OUTSIDE_DOMAIN = Symbol('outside the route domain');
type Found<Value> = Value | null | typeof OUTSIDE_DOMAIN;

function required<Value>(found: Found<Value>): Value {
  if (found === OUTSIDE_DOMAIN) notFoundOutsideRouteDomain();
  if (found === null) notFound();
  return found;
}

function optional<Value>(found: Found<Value>): Value | null {
  return found === OUTSIDE_DOMAIN ? null : found;
}

/** Workshop content over the request's pinned catalog; none on deployment assets. */
export function createWorkshopDatasets(reader: Pick<WikiDatasetReader, 'catalog'> | null): WorkshopDatasets {
  async function readEntry<Kind extends WikiEntryKind>(
    rawSegment: string,
    kind: Kind,
    editionVersion?: string,
  ): Promise<Found<WorkshopEntry<Kind>>> {
    const entryId = parseWorkshopEntrySegment(rawSegment);
    if (reader === null || entryId === null) return OUTSIDE_DOMAIN;
    const catalog = await reader.catalog();
    const dataset = await catalog.workshopEntryDataset(entryId);
    if (dataset === null) return null;
    const workshopPackage = packageOf(dataset);
    const summary = dataset.entries.find((entry) => entry.id === entryId && entry.kind === kind);
    if (summary === undefined) return null;
    const document = editionVersion === undefined
      ? await dataset.entry(entryId, kind)
      : await dataset.entryEdition(entryId, kind, editionVersion);
    if (document === null) return null;
    const citedEntries: WorkshopCitedEntry[] = [];
    for (const citation of wikiEntryCitations(document)) {
      const cited = citation.datasetId === dataset.datasetId ? dataset : await catalog.dataset(citation.datasetId);
      const citedSummary = cited?.entries.find((entry) => entry.id === citation.id && entry.kind === citation.entryKind);
      if (cited && citedSummary) citedEntries.push({ presentation: cited.presentation, summary: citedSummary });
    }
    return {
      workshopPackage,
      document,
      packageEntries: dataset.entries,
      citedEntries,
      releases: [summary.source.version, ...(summary.editions ?? []).map(({ source }) => source.version)],
    };
  }

  async function readIndex<Kind extends WikiEntryKind>(kind: Kind): Promise<WorkshopIndex<Kind> | null> {
    return reader === null ? null : indexOf(await reader.catalog(), kind);
  }

  return Object.freeze({
    requireEntry: async <Kind extends WikiEntryKind>(rawSegment: string, kind: Kind) => (
      required(await readEntry(rawSegment, kind))
    ),
    requireEntryEdition: async <Kind extends WikiEntryKind>(rawSegment: string, kind: Kind, version: string) => (
      required(await readEntry(rawSegment, kind, version))
    ),
    findEntry: async <Kind extends WikiEntryKind>(rawSegment: string, kind: Kind) => (
      optional(await readEntry(rawSegment, kind))
    ),
    async requireIndex<Kind extends WikiEntryKind>(kind: Kind) {
      if (reader === null) notFoundOutsideRouteDomain();
      return readIndex(kind);
    },
    findIndex: readIndex,
  });
}
