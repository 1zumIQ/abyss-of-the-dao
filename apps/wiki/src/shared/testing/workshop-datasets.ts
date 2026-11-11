import {
  WIKI_DATASET_RESOURCES,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  wikiEntryDocumentCodec,
  workshopWikiDatasetId,
  workshopWikiEntryId,
  type WikiCatalogDataset,
  type WikiDatasetEntrySummary,
  type WikiEntryDocument,
} from '@daoyuan/content/wiki-dataset';
import type { ManagedImage } from '@daoyuan/content/images';
import type { WikiCharacterFacets } from '@daoyuan/content/wiki-dataset/character-facets';
import { buildWorkshopDatasetSearch, type WorkshopDatasetSearch } from '@daoyuan/content/workshop-search-build';
import { canonicalJsonIdentity, sha256Utf8 } from '@daoyuan/schema/canonical-json-identity';

/** Workshop Dataset fixtures written into an in-memory Wiki Dataset namespace. */

/** The part of `@daoyuan/data/testing/wiki-dataset-store`'s memory store these fixtures write. */
type MemoryWikiDatasetStore = {
  values: Map<string, string>;
  publish(
    datasets: readonly WikiCatalogDataset[],
    fingerprint?: string,
    workshopEntries?: Readonly<Record<string, string>>,
  ): string;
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
): WikiEntryDocument {
  return {
    ...common(input),
    kind: 'character',
    facets: input.facets ?? {},
    ...(input.extras === undefined ? {} : { extras: input.extras }),
  };
}

export function workshopLore(input: DocumentInput & { category: string }): WikiEntryDocument {
  return { ...common(input), kind: 'lore', category: input.category };
}

export type WorkshopDatasetFixture = Readonly<{
  packageId: string;
  title: string;
  documents: readonly WikiEntryDocument[];
  /** The Dataset's search resources; a Dataset without them publishes no search. */
  search?: WorkshopDatasetSearch;
}>;

/** The fixture with the search resources Workshop publishes for its documents. */
export async function withWorkshopSearch(fixture: WorkshopDatasetFixture): Promise<WorkshopDatasetFixture> {
  return {
    ...fixture,
    search: await buildWorkshopDatasetSearch(workshopWikiDatasetId(fixture.packageId), fixture.documents),
  };
}

function put(store: MemoryWikiDatasetStore, key: (revision: string) => string, value: unknown): string {
  const { canonicalJson, sha256 } = canonicalJsonIdentity(value);
  store.values.set(key(sha256), canonicalJson);
  return sha256;
}

/** Search resources keep their published bytes: a named resource is keyed by their SHA-256. */
function writeSearch(store: MemoryWikiDatasetStore, search: WorkshopDatasetSearch | undefined) {
  if (search === undefined) return { resources: [], search: [] };
  const manifest = sha256Utf8(search.manifest);
  store.values.set(wikiDatasetKeys.resource(manifest), search.manifest);
  return {
    resources: [{ name: WIKI_DATASET_RESOURCES.searchManifest, resource: manifest }],
    search: search.artifacts.map(({ scope, kind, revision, bytes }) => {
      store.values.set(wikiDatasetKeys.search(revision, scope), bytes);
      return { scope, kind, resource: revision };
    }),
  };
}

/** Writes each Dataset's entry documents, search resources and manifest. */
function writeWorkshopDatasets(
  store: MemoryWikiDatasetStore,
  datasets: readonly WorkshopDatasetFixture[],
): Readonly<{ listed: WikiCatalogDataset[]; workshopEntries: Record<string, string> }> {
  const workshopEntries: Record<string, string> = {};
  const listed = datasets.map(({ packageId, title, documents, search }) => {
    const datasetId = workshopWikiDatasetId(packageId);
    const entries: WikiDatasetEntrySummary[] = documents.map((document) => {
      workshopEntries[document.id] = datasetId;
      return {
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
        source: document.sources[0]!,
      };
    });
    const manifest = put(store, wikiDatasetKeys.dataset, wikiDatasetManifestCodec.encode({
      datasetId,
      presentation: { kind: 'workshop', packageId, title },
      entries,
      ...writeSearch(store, search),
    }));
    return { datasetId, source: 'workshop' as const, manifest };
  });
  return { listed, workshopEntries };
}

/** Writes the Datasets and points `wiki:current` at a catalog of them. */
export function publishWorkshopDatasets(
  store: MemoryWikiDatasetStore,
  datasets: readonly WorkshopDatasetFixture[],
  builtin: readonly WikiCatalogDataset[] = [],
): string {
  const { listed, workshopEntries } = writeWorkshopDatasets(store, datasets);
  const fingerprint = canonicalJsonIdentity({ builtin, listed }).sha256;
  return store.publish([...builtin, ...listed], fingerprint, listed.length === 0 ? undefined : workshopEntries);
}
