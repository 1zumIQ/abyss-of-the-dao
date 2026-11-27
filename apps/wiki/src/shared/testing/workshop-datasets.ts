import {
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  wikiEntryDocumentCodec,
  projectWikiWorkshopCitationIndex,
  wikiEntryOwnSource,
  wikiWorkshopCharacterIndexCodec,
  wikiWorkshopCitationIndexCodec,
  wikiWorkshopEntryIndexCodec,
  wikiWorkshopLoreIndexCodec,
  type WikiCatalogDataset,
  type WikiDatasetEntrySummary,
  type WikiEntryDocument,
  type WikiWorkshopCharacterSummary,
  type WikiWorkshopLoreSummary,
} from '@daoyuan/content/wiki-dataset';
import { workshopWikiDatasetId, workshopWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import type { ManagedImage } from '@daoyuan/content/images';
import type { WikiCharacterFacets } from '@daoyuan/content/wiki-dataset/character-facets';
import {
  buildWorkshopSearch,
  type WorkshopSearchArtifact,
} from '@daoyuan/content/workshop-search-build';
import { canonicalJsonIdentity, sha256Utf8 } from '@daoyuan/schema/canonical-json-identity';

/**
 * Workshop Dataset fixtures written into an in-memory Wiki Dataset
 * namespace, with the catalog-level Workshop indexes and search the
 * publication step derives from them.
 */

/** The part of `@daoyuan/data/testing/wiki-dataset-store`'s memory store these fixtures write. */
type MemoryWikiDatasetStore = {
  values: Map<string, string>;
  pointer: string | null;
};

export const TEMPLATE_PACKAGE_ID = 'dlc:daoyuan.template_character';
export const MOD_PACKAGE_ID = `mod:pub_v1_${'0123456789abcdef'.repeat(2)}.sky_city`;

const RELEASE_ID = '0198c0de-0000-7000-8000-0000000000aa';
const RELEASE_RECORD_ID = '0198c0de-0000-7000-8000-0000000000bb';

export function workshopEntryUuid(index: number): string {
  return `0198c0de-0000-7000-8000-${index.toString(16).padStart(12, '0')}`;
}

/** A published Workshop release image as the release image projection gives it. */
export function workshopImage(theme: string, index = 0): ManagedImage {
  const digest = index.toString(16).padStart(64, '0');
  const url = `https://blob.example/packages/${RELEASE_RECORD_ID}/releases/1.2.0/assets/${digest}.webp`;
  return {
    url,
    width: 600,
    height: 900,
    blurDataURL: 'data:image/webp;base64,AAAA',
    og: { url: url.replace(/\.webp$/u, '.og-512w-q88.jpg'), width: 512, height: 768 },
    theme,
    tags: [],
  };
}

type DocumentInput = Readonly<{
  index: number;
  title: string;
  aliases?: string[];
  keywords?: string[];
  summary?: string;
  body?: string;
  images?: ManagedImage[];
  version?: string;
}>;

function common(input: DocumentInput) {
  const entryId = workshopEntryUuid(input.index);
  return {
    id: workshopWikiEntryId(entryId),
    title: input.title,
    aliases: input.aliases ?? [],
    keywords: input.keywords ?? [],
    summary: input.summary ?? `${input.title} summary`,
    body: input.body ?? `${input.title} body`,
    images: input.images ?? [],
    sources: [{ kind: 'workshop' as const, releaseId: RELEASE_ID, entryId, version: input.version ?? '1.2.0' }],
  };
}

export function workshopCharacter(
  input: DocumentInput & { facets?: WikiCharacterFacets; extras?: Record<string, string> },
): Extract<WikiEntryDocument, { kind: 'character' }> {
  return {
    ...common(input),
    kind: 'character',
    facets: input.facets ?? {},
    ...(input.extras === undefined ? {} : { extras: input.extras }),
  };
}

export function workshopLore(input: DocumentInput & { category: string }): Extract<WikiEntryDocument, { kind: 'lore' }> {
  return { ...common(input), kind: 'lore', category: input.category };
}

export type WorkshopDatasetFixture = Readonly<{
  packageId: string;
  title: string;
  documents: readonly WikiEntryDocument[];
  /** Documents of these entries written from earlier releases, each entry's newest first. */
  editions?: readonly WikiEntryDocument[];
}>;

/** The Workshop search Workshop publishes for these Datasets' documents. */
export async function buildFixtureWorkshopSearch(datasets: readonly WorkshopDatasetFixture[]) {
  const documents = datasets.flatMap((dataset) => dataset.documents);
  const written: WorkshopSearchArtifact[] = [];
  const search = await buildWorkshopSearch(documents, {}, async (artifacts) => { written.push(...artifacts); });
  return { ...search, written };
}

type FixtureSearch = Awaited<ReturnType<typeof buildFixtureWorkshopSearch>>;

function put(store: MemoryWikiDatasetStore, key: (revision: string) => string, value: unknown): string {
  const { canonicalJson, sha256 } = canonicalJsonIdentity(value);
  store.values.set(key(sha256), canonicalJson);
  return sha256;
}

/** Writes the search's resources, which keep their published bytes, and returns the catalog's reference. */
function writeSearch(store: MemoryWikiDatasetStore, search: FixtureSearch) {
  const manifest = sha256Utf8(search.manifest);
  for (const { scope, revision, bytes } of search.written) {
    store.values.set(wikiDatasetKeys.search(revision, scope), bytes);
  }
  store.values.set(wikiDatasetKeys.resource(manifest), search.manifest);
  return {
    manifest,
    artifacts: search.artifacts.map(({ scope, kind, revision }) => ({ scope, kind, resource: revision })),
  };
}

/** Writes each Dataset's entry documents and manifest. */
function writeWorkshopDatasets(store: MemoryWikiDatasetStore, datasets: readonly WorkshopDatasetFixture[]) {
  return datasets.map(({ packageId, title, documents, editions = [] }) => {
    const datasetId = workshopWikiDatasetId(packageId);
    const editionsOf = (id: string) => editions.filter((edition) => edition.id === id).map((edition) => {
      const source = wikiEntryOwnSource(edition);
      if (source.kind !== 'workshop') throw new TypeError('A Workshop edition has a Workshop source');
      return { source, document: put(store, wikiDatasetKeys.entry, wikiEntryDocumentCodec.encode(edition)) };
    });
    const entries: WikiDatasetEntrySummary[] = documents.map((document) => ({
      id: document.id,
      kind: document.kind,
      title: document.title,
      aliases: document.aliases,
      // As Workshop publishes them: a character's facets and extras, a Lore entry's category.
      ...(document.kind === 'lore' ? { category: document.category } : {
        facets: document.facets,
        ...(document.extras === undefined ? {} : { extras: document.extras }),
      }),
      document: put(store, wikiDatasetKeys.entry, wikiEntryDocumentCodec.encode(document)),
      source: wikiEntryOwnSource(document),
      ...(editionsOf(document.id).length === 0 ? {} : { editions: editionsOf(document.id) }),
    }));
    const manifest = put(store, wikiDatasetKeys.dataset, wikiDatasetManifestCodec.encode({
      datasetId,
      presentation: { kind: 'workshop', packageId, title },
      entries,
      resources: [],
      search: [],
    }));
    return { datasetId, source: 'workshop' as const, manifest };
  });
}

/**
 * One summary per entry `summarize` describes, in Dataset and then document
 * order, with the packages they name sorted by ID, as the catalog's indexes
 * list them.
 */
function workshopIndex<Summary extends Readonly<{ packageId: string }>>(
  datasets: readonly WorkshopDatasetFixture[],
  summarize: (document: WikiEntryDocument, packageId: string) => Summary | null,
) {
  const summaries = datasets.flatMap(({ packageId, documents }) => documents.flatMap((document) => (
    summarize(document, packageId) ?? []
  )));
  const named = new Set(summaries.map(({ packageId }) => packageId));
  const packages = datasets
    .filter(({ packageId }) => named.has(packageId))
    .map(({ packageId, title }) => ({ packageId, title }))
    .sort((left, right) => (left.packageId < right.packageId ? -1 : left.packageId > right.packageId ? 1 : 0));
  return { packages, summaries };
}

function characterSummary(document: WikiEntryDocument, packageId: string): WikiWorkshopCharacterSummary | null {
  if (document.kind !== 'character') return null;
  const [image] = document.images;
  return {
    id: document.id,
    packageId,
    title: document.title,
    summary: document.summary,
    ...(image === undefined ? {} : { image }),
    ...(Object.keys(document.facets).length === 0 ? {} : { facets: document.facets }),
    ...(document.extras === undefined ? {} : { extras: document.extras }),
  };
}

function loreSummary(document: WikiEntryDocument, packageId: string): WikiWorkshopLoreSummary | null {
  return document.kind === 'lore'
    ? { id: document.id, packageId, title: document.title, aliases: document.aliases, category: document.category }
    : null;
}

/** The edition documents a Dataset's manifest lists: those of its documents' entries. */
function listedEditions({ documents, editions = [] }: WorkshopDatasetFixture): WikiEntryDocument[] {
  const ids = new Set(documents.map(({ id }) => id));
  return editions.filter(({ id }) => ids.has(id));
}

/**
 * Writes the catalog-level Workshop resources: the entry index, the character
 * and Lore indexes and, unless `citations` is false, the citation index.
 */
function writeWorkshopIndexes(
  store: MemoryWikiDatasetStore,
  datasets: readonly WorkshopDatasetFixture[],
  citations: boolean,
) {
  const entryDatasets = Object.fromEntries(datasets.flatMap(({ packageId, documents }) => (
    documents.map(({ id }) => [id, workshopWikiDatasetId(packageId)])
  )));
  const characters = workshopIndex(datasets, characterSummary);
  const lore = workshopIndex(datasets, loreSummary);
  return {
    workshopEntries: put(store, wikiDatasetKeys.resource, wikiWorkshopEntryIndexCodec.encode({ datasets: entryDatasets })),
    workshopCharacters: put(store, wikiDatasetKeys.resource, wikiWorkshopCharacterIndexCodec.encode({
      packages: characters.packages,
      characters: characters.summaries,
    })),
    workshopLore: put(store, wikiDatasetKeys.resource, wikiWorkshopLoreIndexCodec.encode({
      packages: lore.packages,
      lore: lore.summaries,
    })),
    ...(citations ? {
      workshopCitations: put(store, wikiDatasetKeys.resource, wikiWorkshopCitationIndexCodec.encode(
        projectWikiWorkshopCitationIndex(datasets.map((dataset) => ({
          datasetId: workshopWikiDatasetId(dataset.packageId),
          entries: dataset.documents,
          editions: listedEditions(dataset),
        }))),
      )),
    } : {}),
  };
}

/**
 * Writes the Datasets and points `wiki:current` at a catalog of them, with
 * the Workshop indexes while it lists a Workshop Dataset and the Workshop
 * search when one is given. `citations: false` leaves out the citation index,
 * as a catalog written before it did. Returns the catalog revision.
 */
export function publishWorkshopDatasets(
  store: MemoryWikiDatasetStore,
  datasets: readonly WorkshopDatasetFixture[],
  options: Readonly<{ builtin?: readonly WikiCatalogDataset[]; search?: FixtureSearch; citations?: boolean }> = {},
): string {
  const { builtin = [], search, citations = true } = options;
  const listed = writeWorkshopDatasets(store, datasets);
  const catalog = put(store, wikiDatasetKeys.catalog, wikiCatalogCodec.encode({
    fingerprint: canonicalJsonIdentity({ builtin, listed }).sha256,
    datasets: [...builtin, ...listed],
    ...(listed.length === 0 ? {} : writeWorkshopIndexes(store, datasets, citations)),
    ...(search === undefined ? {} : { workshopSearch: writeSearch(store, search) }),
  }));
  store.pointer = wikiCurrentPointerCodec.encodeJson({ catalog });
  return catalog;
}
