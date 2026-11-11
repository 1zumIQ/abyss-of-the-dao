import 'server-only';

import {
  WIKI_DATASET_RESOURCES,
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
  type WikiDatasetManifest,
  type WikiEntryDocument,
  type WikiResourceRevision,
} from '@daoyuan/content/wiki-dataset';
import type { WorkshopDatasetSearch } from '@daoyuan/content/workshop-search-build';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { CATALOG_SEARCH_FORMAT } from '@daoyuan/search/contracts';
import { canonicalJsonIdentity, canonicalJsonSha256, sha256Utf8 } from '@daoyuan/schema/canonical-json-identity';
import { compareUtf16CodeUnits as compareText } from '@daoyuan/schema/text';

/**
 * The shape this build projects a Workshop Dataset in: its entry summaries
 * and the documents they reference. Bump it when that shape changes, so the
 * fingerprint changes and Datasets published by an earlier build are
 * projected again although no selection changed. 2: summaries carry a
 * character's facets and extras.
 */
const WIKI_WORKSHOP_PROJECTION_FORMAT = 2;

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
    // Workshop manifests and indexes are built here, so a new format of either is a new publication.
    ...(workshop.length === 0 ? {} : {
      workshopProjectionFormat: WIKI_WORKSHOP_PROJECTION_FORMAT,
      workshopSearchFormat: CATALOG_SEARCH_FORMAT,
    }),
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

/** A named resource stored as the bytes of its own format. */
function resourceOfBytes(bytes: string): WikiResource {
  const revision = sha256Utf8(bytes);
  return { key: wikiDatasetKeys.resource(revision), revision, json: bytes };
}

/**
 * The revision a publication stores a revision row's document under, or null
 * when the document cannot be decoded.
 */
export function wikiEntryDocumentRevision(document: unknown): WikiResourceRevision | null {
  return readWikiEntryRevisionDocument(document)?.revision ?? null;
}

/**
 * One decode of a revision row's document: its data and the revision a
 * publication stores it under. Null when the document cannot be decoded.
 */
export function readWikiEntryRevisionDocument(
  document: unknown,
): Readonly<{ data: WikiEntryDocument; revision: WikiResourceRevision }> | null {
  const decoded = wikiEntryDocumentCodec.safeDecode(document);
  return decoded.success
    ? { data: decoded.data.data, revision: canonicalJsonSha256(decoded.data) }
    : null;
}

/** What a list filters a character by, left out when it has none. */
function characterSummary(data: Extract<WikiEntryDocument, { kind: 'character' }>) {
  return {
    ...(Object.keys(data.facets).length === 0 ? {} : { facets: data.facets }),
    ...(data.extras === undefined ? {} : { extras: data.extras }),
  };
}

function projectEntry(entry: WikiSelectedEntry): Readonly<{
  document: WikiResource;
  data: WikiEntryDocument;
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
    data,
    summary: {
      id: data.id,
      kind: data.kind,
      title: data.title,
      aliases: data.aliases,
      ...(data.kind === 'lore' ? { category: data.category } : characterSummary(data)),
      document: document.revision,
      source,
    },
  };
}

/** A Dataset's decoded entries: what its manifest lists, before its search resources. */
export type WikiProjectedWorkshopDataset = Readonly<{
  datasetId: WikiDatasetId;
  presentation: WikiDatasetManifest['presentation'];
  summaries: readonly WikiDatasetEntrySummary[];
  documents: readonly WikiResource[];
  /** The decoded documents, in manifest order; the search index is built from them. */
  entries: readonly WikiEntryDocument[];
}>;

/** Decodes one Dataset's documents. */
export function projectWorkshopDataset(dataset: WikiPlannedWorkshopDataset): WikiProjectedWorkshopDataset {
  const entries = dataset.entries.map(projectEntry);
  return {
    datasetId: dataset.datasetId,
    presentation: { kind: 'workshop', packageId: dataset.packageId, title: dataset.title },
    summaries: entries.map(({ summary }) => summary),
    documents: entries.map(({ document }) => document),
    entries: entries.map(({ data }) => data),
  };
}

/** Whether a published manifest lists exactly the projected entries under the same presentation. */
export function listsProjectedEntries(
  manifest: WikiDatasetManifest,
  projected: WikiProjectedWorkshopDataset,
): boolean {
  const content = (presentation: unknown, entries: unknown) => requireCanonicalJson({ presentation, entries });
  return manifest.datasetId === projected.datasetId
    && content(manifest.presentation, manifest.entries) === content(projected.presentation, projected.summaries);
}

/**
 * The Dataset's manifest with its search resources, or without any when the
 * entries exceed what a search index admits.
 */
export function projectWorkshopManifest(
  projected: WikiProjectedWorkshopDataset,
  search: WorkshopDatasetSearch | null,
): Readonly<{ manifest: WikiResource; search: readonly WikiResource[] }> {
  const artifacts = search === null ? [] : [
    ...search.artifacts.map(({ scope, revision, bytes }): WikiResource => ({
      key: wikiDatasetKeys.search(revision, scope),
      revision,
      json: bytes,
    })),
  ];
  const searchManifest = search === null
    ? null
    : resourceOfBytes(search.manifest);
  const manifest = resource(wikiDatasetKeys.dataset, wikiDatasetManifestCodec.encode({
    datasetId: projected.datasetId,
    presentation: projected.presentation,
    entries: [...projected.summaries],
    resources: searchManifest === null
      ? []
      : [{ name: WIKI_DATASET_RESOURCES.searchManifest, resource: searchManifest.revision }],
    search: search === null ? [] : search.artifacts.map(({ scope, kind, revision }) => (
      { scope, kind, resource: revision }
    )),
  }));
  return { manifest, search: searchManifest === null ? [] : [...artifacts, searchManifest] };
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
