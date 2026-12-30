import 'server-only';

import {
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  projectWikiWorkshopCitationIndex,
  wikiEntryDocumentCodec,
  wikiEntryOwnSource,
  wikiWorkshopCharacterIndexCodec,
  wikiWorkshopCitationIndexCodec,
  wikiWorkshopEntryIndexCodec,
  wikiWorkshopLoreIndexCodec,
  type WikiCatalog,
  type WikiCatalogDataset,
  type WikiDatasetEntrySummary,
  type WikiPackageCover,
  type WikiWorkshopPresentation,
  type WikiEntryDocument,
  type WikiEntryOwnSource,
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
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { wikiWorkshopDatasetProjectionCodec, type WikiProjectedEntry } from './dataset-projection';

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
 * 8: smaller multi-document leaves bound index construction in the publishing Worker.
 * 9: stored projections carry the Dataset's presentation, and the fingerprint
 * hashes each Dataset's selection hash, so a run can carry a Dataset whose
 * package did not change from the served catalog.
 *
 * Each Workshop Dataset's selection hash also covers it, so a bump stops every
 * stored Dataset projection (`dataset-projection.ts`) from being reused and
 * every catalog index from being kept as it is. Bump it also when `indexEntry`,
 * the stored projection's fields or an index's shape change: otherwise
 * Datasets whose selections do not change keep serving the old shape.
 */
const WIKI_WORKSHOP_PROJECTION_FORMAT = 9;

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
  /** Cover of that release; left out when it has no image. */
  packageCover?: WikiPackageCover;
  /**
   * The entry's editions of earlier releases, newest release first: the last
   * revision written from each available release older than the selected
   * revision's, where that revision is listed.
   */
  editions: readonly WikiSelectedRevision[];
}>;

/** Revision IDs selected in one snapshot, without their immutable document bodies. */
export type WikiSelectedEntryMetadata =
  Omit<WikiSelectedEntry, 'document' | 'editions'> &
  Readonly<{ editions: readonly Omit<WikiSelectedRevision, 'document'>[] }>;

type WikiFingerprintEntry = Pick<WikiSelectedEntry, 'entryId' | 'packageId' | 'packageTitle' | 'packageCover' | 'revisionId'> & Readonly<{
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
  cover?: WikiPackageCover;
  entries: readonly Entry[];
  /**
   * Hash of everything this Dataset's projection reads: the Workshop
   * projection format, its ID, title and cover, and each entry's selected revision
   * and edition revisions in plan order.
   */
  selection: WikiResourceRevision;
}>;

/**
 * A Workshop Dataset the served catalog lists for a package a run did not
 * read: its selections, and so its references, stay as that catalog has them.
 */
export type WikiCarriedWorkshopDataset = Readonly<{
  datasetId: WikiDatasetId;
  selection: WikiResourceRevision;
  manifest: WikiResourceRevision;
  projection: WikiResourceRevision;
}>;

type WikiPublicationPlan<Entry extends WikiFingerprintEntry> = Readonly<{
  fingerprint: WikiResourceRevision;
  builtin: readonly WikiCatalogDataset[];
  /** Datasets of the packages the run read, in ID order. */
  workshop: readonly WikiPlannedWorkshopDataset<Entry>[];
  /** Datasets taken from the served catalog as they are, in ID order. */
  carried: readonly WikiCarriedWorkshopDataset[];
}>;

/** An immutable resource: its content-derived key and canonical bytes. */
export type WikiResource = Readonly<{
  key: string;
  revision: WikiResourceRevision;
  json: string;
}>;

/** A selected revision that cannot be projected; retrying cannot repair it. */
export class WikiPublicationSourceError extends Error {
  readonly _tag = 'WikiPublicationSourceError';

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'WikiPublicationSourceError';
  }
}

/** What the selection fingerprint hashes of one planned Workshop Dataset. */
function datasetSelection(
  dataset: Pick<WikiPlannedWorkshopDataset<WikiFingerprintEntry>, 'datasetId' | 'title' | 'cover' | 'entries'>,
) {
  return {
    datasetId: dataset.datasetId,
    title: dataset.title,
    ...(dataset.cover === undefined ? {} : { cover: dataset.cover }),
    entries: dataset.entries.map((entry) => ({
      id: workshopWikiEntryId(entry.entryId),
      revision: entry.revisionId,
      editions: entry.editions.map(({ revisionId }) => revisionId),
    })),
  };
}

/**
 * The fingerprint of a catalog listing these Datasets: the builtin manifests,
 * each Workshop Dataset's selection hash and, with any Workshop Dataset, the
 * formats its manifests and indexes are built in. A run hashes the selections
 * of the packages it read, and takes the other hashes from the served catalog.
 */
function wikiPublicationFingerprint(
  builtin: readonly Pick<WikiCatalogDataset, 'datasetId' | 'manifest'>[],
  workshop: readonly Pick<WikiCarriedWorkshopDataset, 'datasetId' | 'selection'>[],
): WikiResourceRevision {
  return canonicalJsonSha256({
    builtin: builtin.map(({ datasetId, manifest }) => ({ datasetId, manifest })),
    // Workshop manifests and indexes are built here, so a new format of either is a new publication.
    ...(workshop.length === 0 ? {} : {
      workshopProjectionFormat: WIKI_WORKSHOP_PROJECTION_FORMAT,
      workshopSearchFormat: CATALOG_SEARCH_FORMAT,
    }),
    workshop: [...workshop]
      .sort((left, right) => compareText(left.datasetId, right.datasetId))
      .map(({ datasetId, selection }) => ({ datasetId, selection })),
  });
}

/**
 * The served catalog's Workshop Datasets as a run can carry them, or null
 * when this build did not write it: a Workshop Dataset without its selection
 * hash or projection, or a fingerprint this build's formats do not give for
 * the listed hashes. Its indexes and search are then this build's too.
 */
export function wikiCarriableWorkshopDatasets(catalog: WikiCatalog): readonly WikiCarriedWorkshopDataset[] | null {
  const carriable: WikiCarriedWorkshopDataset[] = [];
  for (const { datasetId, source, manifest, projection, selection } of catalog.datasets) {
    if (source !== 'workshop') continue;
    if (projection === undefined || selection === undefined) return null;
    carriable.push({ datasetId, selection, manifest, projection });
  }
  const builtin = catalog.datasets.filter(({ source }) => source === 'builtin');
  return wikiPublicationFingerprint(builtin, carriable) === catalog.fingerprint ? carriable : null;
}

/**
 * Groups current selections into Datasets and computes the selection
 * fingerprint. It decodes no document, so a run whose fingerprint is already
 * published ends here. A run that read only some packages passes the served
 * catalog's Datasets of every other package as `carried`.
 */
export function planWikiPublication<Entry extends WikiFingerprintEntry>(
  selections: WikiPublicationSelections<Entry>,
  carried: readonly WikiCarriedWorkshopDataset[] = [],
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
    const planned = {
      datasetId: workshopWikiDatasetId(packageId),
      packageId,
      title: first.packageTitle,
      ...(first.packageCover === undefined ? {} : { cover: first.packageCover }),
      entries: [...entries].sort((left, right) => compareText(left.entryId, right.entryId)),
    };
    return {
      ...planned,
      selection: canonicalJsonSha256({
        workshopProjectionFormat: WIKI_WORKSHOP_PROJECTION_FORMAT,
        ...datasetSelection(planned),
      }),
    };
  }).sort((left, right) => compareText(left.datasetId, right.datasetId));

  const read = new Set(workshop.map(({ datasetId }) => datasetId));
  if (carried.some(({ datasetId }) => read.has(datasetId))) {
    throw new TypeError('A carried Workshop Dataset is also read');
  }
  const sortedCarried = [...carried].sort((left, right) => compareText(left.datasetId, right.datasetId));
  const fingerprint = wikiPublicationFingerprint(builtin, [...workshop, ...sortedCarried]);
  return { fingerprint, builtin, workshop, carried: sortedCarried };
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
function characterSummary(data: Pick<Extract<WikiEntryDocument, { kind: 'character' }>, 'facets' | 'extras'>) {
  return {
    ...(Object.keys(data.facets).length === 0 ? {} : { facets: data.facets }),
    ...(data.extras === undefined ? {} : { extras: data.extras }),
  };
}

/** A revision's document, decoded and stored, or the reason it cannot describe the entry. */
function projectRevision(entryId: string, revision: WikiSelectedRevision): Readonly<{
  document: WikiResource;
  data: WikiEntryDocument;
  source: Extract<WikiEntryOwnSource, { kind: 'workshop' }>;
}> | WikiPublicationSourceError {
  const decoded = wikiEntryDocumentCodec.safeDecode(revision.document);
  if (!decoded.success) {
    return new WikiPublicationSourceError(
      `Wiki revision ${revision.revisionId} holds an invalid document`,
      { cause: decoded.error },
    );
  }
  const data = decoded.data.data;
  const source = wikiEntryOwnSource(data);
  if (
    data.id !== workshopWikiEntryId(entryId)
    || source.kind !== 'workshop'
    || source.entryId !== entryId
    || source.releaseId !== revision.sourceReleaseId
  ) {
    return new WikiPublicationSourceError(
      `Wiki revision ${revision.revisionId} does not describe its entry and source release`,
    );
  }
  return { document: resource(wikiDatasetKeys.entry, decoded.data), data, source };
}

type CitationDocument = Pick<WikiEntryDocument, 'id' | 'kind' | 'sources'>;

/**
 * List, citation and search indexes share these fields, which a stored Dataset
 * projection keeps. The body and other images stay in the immutable document.
 * Absent values are left out, as canonical JSON requires.
 */
function indexEntry(data: WikiEntryDocument): WikiProjectedEntry {
  const { id, title, aliases, keywords, summary, sources } = data;
  const common = { id, title, aliases, keywords, summary, sources };
  if (data.kind === 'lore') return { ...common, kind: data.kind, category: data.category };
  const [image] = data.images;
  return {
    ...common,
    kind: data.kind,
    facets: data.facets,
    ...(data.extras === undefined ? {} : { extras: data.extras }),
    ...(image === undefined ? {} : { image }),
  };
}

function projectEntry(entry: WikiSelectedEntry) {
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
    data: indexEntry(data),
    editions: editions.map(({ data: { id, kind, sources } }) => ({ id, kind, sources })),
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

/** Only the fields needed by the catalog indexes outlive a document batch. */
export type WikiProjectedWorkshopDataset = Readonly<{
  datasetId: WikiDatasetId;
  presentation: Omit<WikiWorkshopPresentation, 'cover'>;
  entries: readonly WikiProjectedEntry[];
  editions: readonly CitationDocument[];
}>;

const DOCUMENT_BATCH_SIZE = 64;

/**
 * Write each batch of immutable documents before loading the next one. Also
 * returns the Dataset's manifest and its stored projection, which a later run
 * reuses while the Dataset's selections stay the same.
 */
export const projectWorkshopDataset = Effect.fn('wiki-authoring.project-workshop-dataset')(function* (
  dataset: WikiPlannedWorkshopDataset<WikiSelectedEntryMetadata>,
  readEntries: (selections: readonly WikiSelectedEntryMetadata[]) => Promise<readonly WikiSelectedEntry[]>,
  writeDocuments: (documents: readonly WikiResource[]) => Effect.Effect<void, unknown>,
) {
  const entries: WikiProjectedEntry[] = [];
  const editions: CitationDocument[] = [];
  const summaries: WikiDatasetEntrySummary[] = [];
  for (let start = 0; start < dataset.entries.length; start += DOCUMENT_BATCH_SIZE) {
    const batch = yield* portStep(() => readEntries(dataset.entries.slice(start, start + DOCUMENT_BATCH_SIZE)));
    const documents: WikiResource[] = [];
    for (const selection of batch) {
      const entry = projectEntry(selection);
      documents.push(...entry.documents);
      entries.push(entry.data);
      editions.push(...entry.editions);
      summaries.push(entry.summary);
    }
    yield* writeDocuments(documents);
  }
  const { datasetId, packageId, title, cover } = dataset;
  const presentation = { kind: 'workshop', packageId, title } as const;
  const manifest = resource(wikiDatasetKeys.dataset, wikiDatasetManifestCodec.encode({
    datasetId,
    presentation: { ...presentation, ...(cover === undefined ? {} : { cover }) },
    entries: summaries,
    resources: [],
    search: [],
  }));
  // Entries in manifest order and editions in produced order, so a reused
  // projection equals a fresh one byte for byte.
  const projection = resource(wikiDatasetKeys.resource, wikiWorkshopDatasetProjectionCodec.encode({
    selection: dataset.selection, manifest: manifest.revision, presentation, entries, editions,
  }));
  return { manifest, projection, index: { datasetId, presentation, entries, editions } };
});

/** The Dataset of every planned Workshop entry, or null when no Workshop Dataset is planned. */
export function projectWorkshopEntryIndex(
  projected: readonly WikiProjectedWorkshopDataset[],
): WikiResource | null {
  if (projected.length === 0) return null;
  return resource(wikiDatasetKeys.resource, wikiWorkshopEntryIndexCodec.encode({
    datasets: Object.fromEntries(projected.flatMap(({ datasetId, entries }) => (
      entries.map(({ id }) => [id, datasetId])
    ))),
  }));
}

/**
 * One summary per entry that `summarize` describes, in Dataset and then
 * manifest order, with the packages those summaries name sorted by ID.
 */
function workshopIndex<Summary extends Readonly<{ packageId: string }>>(
  projected: readonly WikiProjectedWorkshopDataset[],
  summarize: (entry: WikiProjectedEntry, packageId: string) => Summary | null,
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
    const { image } = entry;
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
  manifest: WikiResource;
  reference: NonNullable<WikiCatalog['workshopSearch']>;
}> {
  const manifest = resourceOfBytes(search.manifest);
  return {
    manifest,
    reference: {
      manifest: manifest.revision,
      artifacts: [...search.artifacts],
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
