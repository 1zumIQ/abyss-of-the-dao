import 'server-only';

import {
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  wikiEntryDocumentCodec,
  wikiWorkshopEntryIndexCodec,
  workshopWikiDatasetId,
  workshopWikiEntryId,
  type WikiCatalogDataset,
  type WikiDatasetEntrySummary,
  type WikiDatasetId,
  type WikiResourceRevision,
} from '@daoyuan/content/wiki-dataset';
import { canonicalJsonIdentity, canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';

/** One publicly eligible Workshop entry with its selected editorial revision. */
export type WikiSelectedEntry = Readonly<{
  entryId: string;
  revisionId: string;
  sourceReleaseId: string;
  /** The revision row's document, still undecoded. */
  document: unknown;
  packageId: string;
  /** Display name of the package's highest available release. */
  packageTitle: string;
}>;

/** Everything a publication projects, read from one PostgreSQL snapshot. */
export type WikiPublicationSelections = Readonly<{
  builtin: readonly Readonly<{ datasetId: string; manifestRevision: string }>[];
  entries: readonly WikiSelectedEntry[];
}>;

export type WikiPlannedWorkshopDataset = Readonly<{
  datasetId: WikiDatasetId;
  packageId: string;
  title: string;
  entries: readonly WikiSelectedEntry[];
}>;

export type WikiPublicationPlan = Readonly<{
  fingerprint: WikiResourceRevision;
  builtin: readonly WikiCatalogDataset[];
  workshop: readonly WikiPlannedWorkshopDataset[];
}>;

/** An immutable resource: its content-derived key and canonical bytes. */
export type WikiResource = Readonly<{
  key: string;
  revision: WikiResourceRevision;
  json: string;
}>;

/** A selected revision that cannot be projected; retrying cannot repair it. */
export class WikiPublicationSourceError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'WikiPublicationSourceError';
  }
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Groups current selections into Datasets and computes the selection
 * fingerprint. It decodes no document, so a run whose fingerprint is already
 * published ends here.
 */
export function planWikiPublication(selections: WikiPublicationSelections): WikiPublicationPlan {
  const builtin = selections.builtin
    .map(({ datasetId, manifestRevision }): WikiCatalogDataset => ({
      datasetId,
      source: 'builtin',
      manifest: manifestRevision,
    }))
    .sort((left, right) => compareText(left.datasetId, right.datasetId));

  const byPackage = new Map<string, WikiSelectedEntry[]>();
  for (const entry of selections.entries) {
    const entries = byPackage.get(entry.packageId) ?? [];
    entries.push(entry);
    byPackage.set(entry.packageId, entries);
  }
  const workshop = [...byPackage].map(([packageId, entries]): WikiPlannedWorkshopDataset => {
    const [first] = entries;
    if (first === undefined) throw new TypeError('A planned Dataset has no entry');
    return {
      datasetId: workshopWikiDatasetId(packageId),
      packageId,
      title: first.packageTitle,
      entries: [...entries].sort((left, right) => compareText(left.entryId, right.entryId)),
    };
  }).sort((left, right) => compareText(left.datasetId, right.datasetId));

  const fingerprint = canonicalJsonSha256({
    builtin: builtin.map(({ datasetId, manifest }) => ({ datasetId, manifest })),
    workshop: workshop.map((dataset) => ({
      datasetId: dataset.datasetId,
      title: dataset.title,
      entries: dataset.entries.map((entry) => ({
        id: workshopWikiEntryId(entry.entryId),
        revision: entry.revisionId,
      })),
    })),
  });
  return { fingerprint, builtin, workshop };
}

function resource(key: (revision: WikiResourceRevision) => string, envelope: unknown): WikiResource {
  const { canonicalJson, sha256 } = canonicalJsonIdentity(envelope);
  return { key: key(sha256), revision: sha256, json: canonicalJson };
}

/**
 * The revision a publication stores a revision row's document under, or null
 * when the document cannot be decoded.
 */
export function wikiEntryDocumentRevision(document: unknown): WikiResourceRevision | null {
  const decoded = wikiEntryDocumentCodec.safeDecode(document);
  return decoded.success ? canonicalJsonSha256(decoded.data) : null;
}

function projectEntry(entry: WikiSelectedEntry): Readonly<{
  document: WikiResource;
  summary: WikiDatasetEntrySummary;
}> {
  const decoded = wikiEntryDocumentCodec.safeDecode(entry.document);
  if (!decoded.success) {
    throw new WikiPublicationSourceError(
      `Wiki revision ${entry.revisionId} holds an invalid document`,
      { cause: decoded.error },
    );
  }
  const data = decoded.data.data;
  const [source] = data.sources;
  if (
    data.id !== workshopWikiEntryId(entry.entryId)
    || source?.kind !== 'workshop'
    || source.entryId !== entry.entryId
    || source.releaseId !== entry.sourceReleaseId
  ) {
    throw new WikiPublicationSourceError(
      `Wiki revision ${entry.revisionId} does not describe its entry and source release`,
    );
  }
  const document = resource(wikiDatasetKeys.entry, decoded.data);
  return {
    document,
    summary: {
      id: data.id,
      kind: data.kind,
      title: data.title,
      aliases: data.aliases,
      ...(data.kind === 'lore' ? { category: data.category } : {}),
      document: document.revision,
      source,
    },
  };
}

/** Decodes one Dataset's documents and builds its manifest. */
export function projectWorkshopDataset(dataset: WikiPlannedWorkshopDataset): Readonly<{
  manifest: WikiResource;
  documents: readonly WikiResource[];
}> {
  const entries = dataset.entries.map(projectEntry);
  const manifest = resource(wikiDatasetKeys.dataset, wikiDatasetManifestCodec.encode({
    datasetId: dataset.datasetId,
    presentation: { kind: 'workshop', packageId: dataset.packageId, title: dataset.title },
    entries: entries.map(({ summary }) => summary),
    resources: [],
    // Workshop search resources follow the roadmap's M0 index-build spike.
    search: [],
  }));
  return { manifest, documents: entries.map(({ document }) => document) };
}

/** The Dataset of every planned Workshop entry, or null when no Workshop Dataset is planned. */
export function projectWorkshopEntryIndex(
  datasets: readonly WikiPlannedWorkshopDataset[],
): WikiResource | null {
  if (datasets.length === 0) return null;
  return resource(wikiDatasetKeys.resource, wikiWorkshopEntryIndexCodec.encode({
    datasets: Object.fromEntries(datasets.flatMap(({ datasetId, entries }) => (
      entries.map(({ entryId }) => [workshopWikiEntryId(entryId), datasetId])
    ))),
  }));
}

export function projectCatalog(
  fingerprint: WikiResourceRevision,
  datasets: readonly WikiCatalogDataset[],
  workshopEntries: WikiResourceRevision | null,
): WikiResource {
  return resource(wikiDatasetKeys.catalog, wikiCatalogCodec.encode({
    fingerprint,
    datasets: [...datasets].sort((left, right) => compareText(left.datasetId, right.datasetId)),
    ...(workshopEntries === null ? {} : { workshopEntries }),
  }));
}

export function encodeCurrentPointer(catalog: WikiResourceRevision): string {
  return wikiCurrentPointerCodec.encodeJson({ catalog });
}
