import {
  assertSearchScopeDocumentLimit,
  buildSearchManifest,
  buildSearchScopeArtifacts,
  hashSearchDocumentSet,
  SearchArtifactBudgetError,
} from '@daoyuan/search/build';
import { canonicalizeCatalogSearchDocuments, type CatalogSearchDocument } from '@daoyuan/search/contracts';
import { projectSearchDocument } from '@daoyuan/search/document';
import { CATALOG_SEARCH_SCOPE_ENTRY_KIND, wikiEntrySearchKey, WIKI_ENTRY_SEARCH_SCOPES, type WikiEntrySearchScope } from '@daoyuan/content/search';
import {
  WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT,
  type WikiDatasetSearchReference,
  type WikiEntryDocument,
} from '@daoyuan/content/wiki-dataset';
import { CATALOG_SEARCH_ARTIFACT_KINDS } from '@daoyuan/search/resource';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import {
  WIKI_CHARACTER_FACET_FIELDS,
  type WikiCharacterFacets,
} from '@daoyuan/content/wiki-dataset/character-facets';
import {
  WORKSHOP_SEARCH_SOURCE,
  workshopSearchArtifactPolicy,
} from '@daoyuan/content/workshop-search';

/**
 * A search manifest keeps a timestamp outside its revision. The Workshop
 * index is a function of its documents alone, so the same documents must give
 * the same bytes: the timestamp is this constant.
 */
const WORKSHOP_SEARCH_GENERATED_AT = '1970-01-01T00:00:00.000Z';

/**
 * The canonical JSON size of one scope's documents above which no index is
 * built. A native index measures about ten times its documents (3.3 MB from
 * 317 kB for the v55 characters), so this keeps it inside the format's 8 MiB
 * and refuses oversized Workshop content before the publication step spends
 * the memory and CPU of building an index. A summary-sized document measures
 * about 0.8 kB with its pinyin fields, so a scope admits roughly 800 entries
 * (measured 2026-11-11: 1,000 such documents gave 791 kB of documents and a
 * 3.5 MB native index, built in 0.9 s of CPU on a laptop).
 */
export const WORKSHOP_SEARCH_DOCUMENT_BYTES = 640 * 1_024;

const utf8 = new TextEncoder();

export type WorkshopSearchEntry = Pick<
  WikiEntryDocument,
  'id' | 'kind' | 'title' | 'aliases' | 'keywords' | 'summary'
> & Readonly<{ category?: string; facets?: WikiCharacterFacets; extras?: Readonly<Record<string, string>> }>;

/** The canonical documents of each Workshop search scope, in scope order. */
export type WorkshopSearchDocuments = Readonly<{
  scopes: readonly Readonly<{
    scope: WikiEntrySearchScope;
    documents: readonly CatalogSearchDocument[];
    /** The hash the scope's manifest descriptor carries for these documents. */
    documentSetHash: `sha256:${string}`;
  }>[];
}>;

export type WorkshopSearch = Readonly<{
  /** Bytes of the search manifest. */
  manifest: string;
  searchRevision: `sha256:${string}`;
  /** One artifact per scope and kind, as a catalog references them. */
  artifacts: readonly Readonly<{
    scope: WikiEntrySearchScope;
    kind: WikiDatasetSearchReference['kind'];
    /** SHA-256 of `bytes`, the artifact's resource revision. */
    revision: string;
    bytes: string;
  }>[];
}>;

/** What a reader searches a list by; entry bodies stay out. */
function searchDocument(entry: WorkshopSearchEntry): CatalogSearchDocument {
  return projectSearchDocument({
    key: wikiEntrySearchKey(entry.kind, entry.id),
    title: entry.title,
    aliases: entry.aliases,
    keywords: [
      ...entry.keywords,
      ...(entry.category === undefined ? [] : [entry.category]),
      ...WIKI_CHARACTER_FACET_FIELDS.flatMap((field) => entry.facets?.[field] ?? []),
      ...Object.values(entry.extras ?? {}),
    ],
    content: entry.summary,
  });
}

/**
 * Projects and canonicalizes the search documents of every Workshop entry,
 * with the builtin pinyin projection. Throws `SearchArtifactBudgetError` from
 * `@daoyuan/search/build` when a scope's documents exceed
 * `WORKSHOP_SEARCH_DOCUMENT_BYTES` or the format's per-scope document limit.
 */
export async function projectWorkshopSearchDocuments(
  entries: readonly WorkshopSearchEntry[],
): Promise<WorkshopSearchDocuments> {
  const scopes = [];
  for (const scope of WIKI_ENTRY_SEARCH_SCOPES) {
    const documents = canonicalizeCatalogSearchDocuments(
      entries
        .filter(({ kind }) => kind === CATALOG_SEARCH_SCOPE_ENTRY_KIND[scope])
        .map(searchDocument),
    );
    assertSearchScopeDocumentLimit(scope, documents);
    const bytes = utf8.encode(canonicalizeJson(documents)).byteLength;
    if (bytes > WORKSHOP_SEARCH_DOCUMENT_BYTES) {
      throw new SearchArtifactBudgetError(
        `The Workshop entries hold ${bytes} bytes of ${scope} search documents, exceeding ${WORKSHOP_SEARCH_DOCUMENT_BYTES}`,
      );
    }
    scopes.push({ scope, documents, documentSetHash: await hashSearchDocumentSet(documents) });
  }
  return { scopes };
}

/**
 * The Workshop search resources of projected documents, in the builtin
 * formats. Throws `SearchArtifactBudgetError` when an artifact exceeds the
 * format's limits.
 */
export async function buildWorkshopSearch(documents: WorkshopSearchDocuments): Promise<WorkshopSearch> {
  const scopes = [];
  for (const { scope, documents: scopeDocuments } of documents.scopes) {
    scopes.push({
      scope,
      ...await buildSearchScopeArtifacts(WORKSHOP_SEARCH_SOURCE, scope, scopeDocuments, workshopSearchArtifactPolicy),
    });
  }
  const { manifestPayload, searchRevision } = await buildSearchManifest({
    sourceVersion: WORKSHOP_SEARCH_SOURCE,
    generatedAt: WORKSHOP_SEARCH_GENERATED_AT,
    scopes: Object.fromEntries(scopes.map(({ scope, descriptor }) => [scope, descriptor])),
    policy: workshopSearchArtifactPolicy,
  });
  const revision = (payload: Readonly<{ sha256: string }>) => payload.sha256.slice('sha256:'.length);
  return {
    manifest: manifestPayload.bytes,
    searchRevision,
    // Per scope in Dataset kind order, as builtin manifests list them.
    artifacts: scopes.flatMap((built) => CATALOG_SEARCH_ARTIFACT_KINDS
      .map((artifact) => ({
        scope: built.scope,
        kind: WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT[artifact],
        revision: revision(built[artifact]),
        bytes: built[artifact].bytes,
      }))
      .sort((left, right) => compareUtf16CodeUnits(left.kind, right.kind))),
  };
}
