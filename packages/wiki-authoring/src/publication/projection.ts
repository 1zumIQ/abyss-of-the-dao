import 'server-only';

import {
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  projectWikiWorkshopCitationIndex,
  wikiEntryDocumentCodec,
  wikiWorkshopCharacterIndexCodec,
  wikiWorkshopCitationIndexCodec,
  wikiWorkshopEntryIndexCodec,
  wikiWorkshopLoreIndexCodec,
  type WikiCatalog,
  type WikiCatalogDataset,
  type WikiDatasetEntrySummary,
  type WikiDatasetPresentation,
  type WikiEntryDocument,
  type WikiResourceRevision,
  type WikiWorkshopCharacterSummary,
  type WikiWorkshopLoreSummary,
} from '@daoyuan/content/wiki-dataset';
import {
  workshopWikiDatasetId,
  workshopWikiEntryId,
  type WikiDatasetId,
} from '@daoyuan/content/wiki-dataset/identity';
import type { WorkshopSearch } from '@daoyuan/content/workshop-search-build';
import { CATALOG_SEARCH_FORMAT } from '@daoyuan/search/contracts';
import { canonicalJsonIdentity, canonicalJsonSha256, sha256Utf8 } from '@daoyuan/schema/canonical-json-identity';
import { compareUtf16CodeUnits as compareText } from '@daoyuan/schema/text';

/**
 * The shape this build projects Workshop content in: Dataset entry summaries,
 * the documents they reference and the catalog's Workshop resources. Bump it
 * when that shape changes, so the fingerprint changes and content published
 * by an earlier build is projected again although no selection changed.
 * 2: summaries carry a character's facets and extras. 3: catalog-level
 * gallery indexes and search; Datasets carry no search. 4: the character
 * index carries summaries and the Lore index aliases. 5: summaries carry the
 * entry's editions of earlier releases. 6: the catalog names the citation index.
 * 7: character and Lore search partition independently on stable document keys.
 */
const WIKI_WORKSHOP_PROJECTION_FORMAT = 7;

/** One editorial revision as a publication projects it. */
export type WikiSelectedRevision = Readonly<{
  revisionId: string;
  sourceReleaseId: string;
  /** The revision row's document, still undecoded. */
  document: unknown;
}>;

/** One publicly eligible Workshop entry with its selected editorial revision. */
export type WikiSelectedEntry = WikiSelectedRevision & Readonly<{
  entryId: string;
  packageId: string;
  /** Display name of the package's highest available release. */
  packageTitle: string;
  /**
   * The entry's editions of earlier releases, newest release first: the last
   * revision written from each available release older than the selected
   * revision's, where that revision is listed.
   */
  editions: readonly WikiSelectedRevision[];
}>;

type WikiFingerprintEntry = Pick<WikiSelectedEntry, 'entryId' | 'packageId' | 'packageTitle' | 'revisionId'> & Readonly<{
  editions: readonly Pick<WikiSelectedRevision, 'revisionId'>[];
}>;

/** The selections from one PostgreSQL snapshot. Projection also needs their documents. */
export type WikiPublicationSelections<Entry extends WikiFingerprintEntry = WikiSelectedEntry> = Readonly<{
  builtin: readonly Readonly<{ datasetId: string; manifestRevision: string }>[];
  entries: readonly Entry[];
}>;

type WikiPlannedWorkshopDataset<Entry extends WikiFingerprintEntry = WikiSelectedEntry> = Readonly<{
  datasetId: WikiDatasetId;
  packageId: string;
  title: string;
  entries: readonly Entry[];
}>;

type WikiPublicationPlan<Entry extends WikiFingerprintEntry> = Readonly<{
  fingerprint: WikiResourceRevision;
  builtin: readonly WikiCatalogDataset[];
  workshop: readonly WikiPlannedWorkshopDataset<Entry>[];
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
export function planWikiPublication<Entry extends WikiFingerprintEntry>(
  selections: WikiPublicationSelections<Entry>,
): WikiPublicationPlan<Entry> {
  const builtin = selections.builtin
    .map(({ datasetId, manifestRevision }): WikiCatalogDataset => ({
      datasetId,
      source: 'builtin',
      manifest: manifestRevision,
    }))
    .sort((left, right) => compareText(left.datasetId, right.datasetId));

  const byPackage = new Map<string, Entry[]>();
  for (const entry of selections.entries) {
    const entries = byPackage.get(entry.packageId) ?? [];
    entries.push(entry);
    byPackage.set(entry.packageId, entries);
  }
  const workshop = [...byPackage].map(([packageId, entries]): WikiPlannedWorkshopDataset<Entry> => {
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
        editions: entry.editions.map(({ revisionId }) => revisionId),
      })),
    })),
  });
  return { fingerprint, builtin, workshop };
}

/**
 * The fingerprint a publication of these selections writes into its catalog.
 * It covers this build's projection formats, so it equals a published
 * catalog's only when that catalog was projected by the same formats.
 */
export function wikiSelectionFingerprint(selections: WikiPublicationSelections<WikiFingerprintEntry>): WikiResourceRevision {
  return planWikiPublication(selections).fingerprint;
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

/** A revision's document, decoded and stored, or the reason it cannot describe the entry. */
function projectRevision(entryId: string, revision: WikiSelectedRevision): Readonly<{
  document: WikiResource;
  data: WikiEntryDocument;
  source: Extract<WikiEntryDocument['sources'][number], { kind: 'workshop' }>;
}> | WikiPublicationSourceError {
  const decoded = wikiEntryDocumentCodec.safeDecode(revision.document);
  if (!decoded.success) {
    return new WikiPublicationSourceError(
      `Wiki revision ${revision.revisionId} holds an invalid document`,
      { cause: decoded.error },
    );
  }
  const data = decoded.data.data;
  const [source] = data.sources;
  if (
    data.id !== workshopWikiEntryId(entryId)
    || source?.kind !== 'workshop'
    || source.entryId !== entryId
    || source.releaseId !== revision.sourceReleaseId
  ) {
    return new WikiPublicationSourceError(
      `Wiki revision ${revision.revisionId} does not describe its entry and source release`,
    );
  }
  return { document: resource(wikiDatasetKeys.entry, decoded.data), data, source };
}

function projectEntry(entry: WikiSelectedEntry): Readonly<{
  documents: readonly WikiResource[];
  data: WikiEntryDocument;
  editions: readonly WikiEntryDocument[];
  summary: WikiDatasetEntrySummary;
}> {
  const selected = projectRevision(entry.entryId, entry);
  if (selected instanceof Error) throw selected;
  const { document, data, source } = selected;
  // An edition is an addition to a public entry: one that cannot be projected
  // is left out, where an unprojectable selection fails the publication.
  const editions = entry.editions.flatMap((revision) => {
    const edition = projectRevision(entry.entryId, revision);
    return edition instanceof Error || edition.data.kind !== data.kind ? [] : [edition];
  });
  return {
    documents: [document, ...editions.map((edition) => edition.document)],
    data,
    editions: editions.map((edition) => edition.data),
    summary: {
      id: data.id,
      kind: data.kind,
      title: data.title,
      aliases: data.aliases,
      ...(data.kind === 'lore' ? { category: data.category } : characterSummary(data)),
      document: document.revision,
      source,
      ...(editions.length === 0 ? {} : {
        editions: editions.map((edition) => ({ source: edition.source, document: edition.document.revision })),
      }),
    },
  };
}

/** A Dataset's decoded entries: what its manifest and the catalog's Workshop resources list. */
export type WikiProjectedWorkshopDataset = Readonly<{
  datasetId: WikiDatasetId;
  presentation: Extract<WikiDatasetPresentation, { kind: 'workshop' }>;
  summaries: readonly WikiDatasetEntrySummary[];
  documents: readonly WikiResource[];
  /** The decoded selected documents, in manifest order; the Workshop indexes and search are built from them. */
  entries: readonly WikiEntryDocument[];
  /** The decoded edition documents its summaries list, in manifest order. */
  editions: readonly WikiEntryDocument[];
}>;

/** Decodes one Dataset's documents. */
export function projectWorkshopDataset(dataset: WikiPlannedWorkshopDataset): WikiProjectedWorkshopDataset {
  const entries = dataset.entries.map(projectEntry);
  return {
    datasetId: dataset.datasetId,
    presentation: { kind: 'workshop', packageId: dataset.packageId, title: dataset.title },
    summaries: entries.map(({ summary }) => summary),
    documents: entries.flatMap(({ documents }) => documents),
    entries: entries.map(({ data }) => data),
    editions: entries.flatMap(({ editions }) => editions),
  };
}

/** The Dataset's manifest. Its search is the catalog's, so it names no resource. */
export function projectWorkshopManifest(projected: WikiProjectedWorkshopDataset): WikiResource {
  return resource(wikiDatasetKeys.dataset, wikiDatasetManifestCodec.encode({
    datasetId: projected.datasetId,
    presentation: projected.presentation,
    entries: [...projected.summaries],
    resources: [],
    search: [],
  }));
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

/**
 * One summary per entry that `summarize` describes, in Dataset and then
 * manifest order, with the packages those summaries name sorted by ID.
 */
function workshopIndex<Summary extends Readonly<{ packageId: string }>>(
  projected: readonly WikiProjectedWorkshopDataset[],
  summarize: (entry: WikiEntryDocument, packageId: string) => Summary | null,
) {
  const summaries = projected.flatMap(({ presentation, entries }) => entries.flatMap((entry) => (
    summarize(entry, presentation.packageId) ?? []
  )));
  const named = new Set(summaries.map(({ packageId }) => packageId));
  const packages = projected
    .filter(({ presentation }) => named.has(presentation.packageId))
    .map(({ presentation: { packageId, title } }) => ({ packageId, title }))
    .sort((left, right) => compareText(left.packageId, right.packageId));
  return { packages, summaries };
}

/** Every planned Workshop character, for the gallery; null when no Workshop Dataset is planned. */
export function projectWorkshopCharacterIndex(
  projected: readonly WikiProjectedWorkshopDataset[],
): WikiResource | null {
  if (projected.length === 0) return null;
  const { packages, summaries } = workshopIndex(projected, (entry, packageId): WikiWorkshopCharacterSummary | null => {
    if (entry.kind !== 'character') return null;
    const [image] = entry.images;
    return {
      id: entry.id,
      packageId,
      title: entry.title,
      summary: entry.summary,
      ...(image === undefined ? {} : { image }),
      ...characterSummary(entry),
    };
  });
  return resource(wikiDatasetKeys.resource, wikiWorkshopCharacterIndexCodec.encode({
    packages,
    characters: summaries,
  }));
}

/** Every planned Workshop Lore entry; null when no Workshop Dataset is planned. */
export function projectWorkshopLoreIndex(
  projected: readonly WikiProjectedWorkshopDataset[],
): WikiResource | null {
  if (projected.length === 0) return null;
  const { packages, summaries } = workshopIndex(projected, (entry, packageId): WikiWorkshopLoreSummary | null => (
    entry.kind === 'lore'
      ? { id: entry.id, packageId, title: entry.title, aliases: entry.aliases, category: entry.category }
      : null
  ));
  return resource(wikiDatasetKeys.resource, wikiWorkshopLoreIndexCodec.encode({ packages, lore: summaries }));
}

/** Who cites whom among the planned Workshop documents; null when no Workshop Dataset is planned. */
export function projectWorkshopCitationIndex(
  projected: readonly WikiProjectedWorkshopDataset[],
): WikiResource | null {
  if (projected.length === 0) return null;
  return resource(
    wikiDatasetKeys.resource,
    wikiWorkshopCitationIndexCodec.encode(projectWikiWorkshopCitationIndex(projected)),
  );
}

/** The Workshop search resources and the catalog's reference to them. */
export function projectWorkshopSearch(search: WorkshopSearch): Readonly<{
  /** Every artifact, then the search manifest, in the order they are written. */
  resources: readonly WikiResource[];
  reference: NonNullable<WikiCatalog['workshopSearch']>;
}> {
  const manifest = resourceOfBytes(search.manifest);
  return {
    resources: [
      ...search.artifacts.flatMap(({ scope, revision, bytes }): WikiResource[] => bytes === undefined ? [] : [{
        key: wikiDatasetKeys.search(revision, scope),
        revision,
        json: bytes,
      }]),
      manifest,
    ],
    reference: {
      manifest: manifest.revision,
      artifacts: search.artifacts.map(({ scope, kind, revision }) => ({ scope, kind, resource: revision })),
    },
  };
}

/** The catalog of these references; its Datasets are listed in ID order. */
export function projectCatalog(catalog: WikiCatalog): WikiResource {
  return resource(wikiDatasetKeys.catalog, wikiCatalogCodec.encode({
    ...catalog,
    datasets: [...catalog.datasets].sort((left, right) => compareText(left.datasetId, right.datasetId)),
  }));
}

export function encodeCurrentPointer(catalog: WikiResourceRevision): string {
  return wikiCurrentPointerCodec.encodeJson({ catalog });
}
