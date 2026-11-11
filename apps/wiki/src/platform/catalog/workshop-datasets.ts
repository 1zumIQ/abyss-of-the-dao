import 'server-only';

import { notFound } from 'next/navigation';
import {
  wikiDatasetKeys,
  workshopWikiDatasetId,
  type WikiDatasetEntrySummary,
  type WikiEntryDocument,
  type WikiEntryKind,
} from '@daoyuan/content/wiki-dataset';
import {
  parseWorkshopEntrySegment,
  parseWorkshopPackageSegment,
} from '@daoyuan/content/wiki-dataset/routes';
import {
  WikiDatasetUnavailableError,
  type PinnedWikiDataset,
  type WikiDatasetReader,
} from '@daoyuan/data/dataset-reader';

import { notFoundOutsideRouteDomain } from './response-cache';

/** One Lore category of a Workshop Dataset, with its entries in manifest order. */
type WorkshopLoreCategory = Readonly<{
  category: string;
  entries: readonly WikiDatasetEntrySummary[];
}>;

/** A published Workshop Dataset, as its list, detail and sitemap routes read it. */
export type WorkshopPackage = Readonly<{
  packageId: string;
  title: string;
  dataset: PinnedWikiDataset;
  characters: readonly WikiDatasetEntrySummary[];
  lore: readonly WikiDatasetEntrySummary[];
  /** Categories in order of their first entry in the manifest. */
  loreCategories: readonly WorkshopLoreCategory[];
}>;

export type WorkshopEntry<Kind extends WikiEntryKind = WikiEntryKind> = Readonly<{
  workshopPackage: WorkshopPackage;
  summary: WikiDatasetEntrySummary;
  document: Extract<WikiEntryDocument, { kind: Kind }>;
}>;

/**
 * Workshop Datasets of the request's pinned catalog. Every read resolves the
 * catalog and the Dataset manifest, so a caller above every Suspense boundary
 * fails unusable published bytes with the reader's retryable error. Lists and
 * details derive membership from the manifest alone: an entry the manifest no
 * longer lists is gone from all of them.
 */
export type WorkshopDatasets = Readonly<{
  /**
   * The package a list route names: a 404 that is never stored on deployment
   * assets or for a segment that cannot name a package, a stored 404 for a
   * package the catalog does not publish.
   */
  requirePackage(rawSegment: string): Promise<WorkshopPackage>;
  /**
   * The entry a detail route names, with its Dataset: a 404 that is never
   * stored on deployment assets or for a segment that is no entry UUID, a
   * stored 404 for an entry the catalog does not publish as this kind.
   */
  requireEntry<Kind extends WikiEntryKind>(rawSegment: string, kind: Kind): Promise<WorkshopEntry<Kind>>;
  /** The same read for metadata: null wherever `requirePackage` answers 404. */
  findPackage(rawSegment: string): Promise<WorkshopPackage | null>;
  /** The same read for metadata: null wherever `requireEntry` answers 404. */
  findEntry<Kind extends WikiEntryKind>(rawSegment: string, kind: Kind): Promise<WorkshopEntry<Kind> | null>;
  /** Every published Workshop Dataset in catalog order; none on deployment assets. */
  list(): Promise<readonly WorkshopPackage[]>;
}>;

function groupLore(lore: readonly WikiDatasetEntrySummary[]): readonly WorkshopLoreCategory[] {
  const groups = new Map<string, WikiDatasetEntrySummary[]>();
  for (const entry of lore) {
    const category = entry.category ?? '';
    const group = groups.get(category);
    if (group) group.push(entry);
    else groups.set(category, [entry]);
  }
  return [...groups].map(([category, entries]) => ({ category, entries }));
}

function projectPackage(dataset: PinnedWikiDataset): WorkshopPackage {
  const { presentation } = dataset;
  if (presentation.kind !== 'workshop' || workshopWikiDatasetId(presentation.packageId) !== dataset.datasetId) {
    const key = wikiDatasetKeys.dataset(dataset.manifestRevision);
    throw new WikiDatasetUnavailableError(`${key} is not the Workshop Dataset ${dataset.datasetId}`, { key });
  }
  const characters = dataset.entries.filter(({ kind }) => kind === 'character');
  const lore = dataset.entries.filter(({ kind }) => kind === 'lore');
  return Object.freeze({
    packageId: presentation.packageId,
    title: presentation.title,
    dataset,
    characters,
    lore,
    loreCategories: groupLore(lore),
  });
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

/** Workshop Datasets over the request's pinned catalog; none on deployment assets. */
export function createWorkshopDatasets(reader: Pick<WikiDatasetReader, 'catalog'> | null): WorkshopDatasets {
  async function readPackage(rawSegment: string): Promise<Found<WorkshopPackage>> {
    const packageId = parseWorkshopPackageSegment(rawSegment);
    if (reader === null || packageId === null) return OUTSIDE_DOMAIN;
    const dataset = await (await reader.catalog()).dataset(workshopWikiDatasetId(packageId));
    return dataset === null ? null : projectPackage(dataset);
  }

  async function readEntry<Kind extends WikiEntryKind>(
    rawSegment: string,
    kind: Kind,
  ): Promise<Found<WorkshopEntry<Kind>>> {
    const entryId = parseWorkshopEntrySegment(rawSegment);
    if (reader === null || entryId === null) return OUTSIDE_DOMAIN;
    const dataset = await (await reader.catalog()).workshopEntryDataset(entryId);
    if (dataset === null) return null;
    const workshopPackage = projectPackage(dataset);
    const summary = dataset.entries.find((entry) => entry.id === entryId && entry.kind === kind);
    const document = summary === undefined ? null : await dataset.entry(entryId, kind);
    if (summary === undefined || document === null) return null;
    return {
      workshopPackage,
      summary,
      document: document as Extract<WikiEntryDocument, { kind: Kind }>,
    };
  }

  return Object.freeze({
    requirePackage: async (rawSegment: string) => required(await readPackage(rawSegment)),
    requireEntry: async <Kind extends WikiEntryKind>(rawSegment: string, kind: Kind) => (
      required(await readEntry(rawSegment, kind))
    ),
    findPackage: async (rawSegment: string) => optional(await readPackage(rawSegment)),
    findEntry: async <Kind extends WikiEntryKind>(rawSegment: string, kind: Kind) => (
      optional(await readEntry(rawSegment, kind))
    ),
    async list(): Promise<readonly WorkshopPackage[]> {
      if (reader === null) return [];
      const catalog = await reader.catalog();
      const datasets = await Promise.all(catalog.datasets
        .filter(({ source }) => source === 'workshop')
        .map(({ datasetId }) => catalog.dataset(datasetId)));
      return datasets.flatMap((dataset) => (dataset === null ? [] : [projectPackage(dataset)]));
    },
  });
}
