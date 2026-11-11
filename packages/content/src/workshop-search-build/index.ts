import { buildSearchManifest, buildSearchScopeArtifacts, SearchArtifactBudgetError } from '@daoyuan/search/build';
import { canonicalizeCatalogSearchDocuments, type CatalogSearchDocument } from '@daoyuan/search/contracts';
import { projectSearchDocument } from '@daoyuan/search/document';
import { CATALOG_SEARCH_SCOPE_ENTRY_KIND, wikiEntrySearchKey } from '@daoyuan/content/search';
import {
  WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT,
  type WikiDatasetSearchReference,
  type WikiEntryDocument,
} from '@daoyuan/content/wiki-dataset';
import { CATALOG_SEARCH_ARTIFACT_KINDS } from '@daoyuan/search/resource';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import type { WikiDatasetId } from '@daoyuan/content/wiki-dataset/identity';
import {
  WIKI_CHARACTER_FACET_FIELDS,
  type WikiCharacterFacets,
} from '@daoyuan/content/wiki-dataset/character-facets';
import {
  WORKSHOP_SEARCH_SCOPES,
  workshopSearchArtifactPolicy,
  type WorkshopSearchScope,
} from '@daoyuan/content/workshop-search';

/**
 * A search manifest keeps a timestamp outside its revision. A Workshop index
 * is a function of its documents alone, so the same documents must give the
 * same bytes: the timestamp is this constant.
 */
const WORKSHOP_SEARCH_GENERATED_AT = '1970-01-01T00:00:00.000Z';

/**
 * The canonical JSON size of one scope's documents above which no index is
 * built. A native index measures about ten times its documents (3.3 MB from
 * 317 kB for the v55 characters), so this keeps it inside the format's 8 MiB
 * and refuses an oversized Dataset before the publication step spends the
 * memory and CPU of building one.
 */
export const WORKSHOP_SEARCH_DOCUMENT_BYTES = 640 * 1_024;

const utf8 = new TextEncoder();

export type WorkshopSearchEntry = Pick<
  WikiEntryDocument,
  'id' | 'kind' | 'title' | 'aliases' | 'keywords' | 'summary' | 'body'
> & Readonly<{ category?: string; facets?: WikiCharacterFacets; extras?: Readonly<Record<string, string>> }>;

export type WorkshopDatasetSearch = Readonly<{
  /** Bytes of the Dataset's `search-manifest` resource. */
  manifest: string;
  searchRevision: `sha256:${string}`;
  /** One artifact per scope and kind, as the Dataset manifest references them. */
  artifacts: readonly Readonly<{
    scope: WorkshopSearchScope;
    kind: WikiDatasetSearchReference['kind'];
    /** SHA-256 of `bytes`, the artifact's resource revision. */
    revision: string;
    bytes: string;
  }>[];
}>;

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
    content: [entry.summary, entry.body].filter(Boolean).join('\n'),
  });
}

/**
 * The search resources of one Workshop Dataset, in the builtin formats and
 * with the builtin pinyin projection. Throws `SearchArtifactBudgetError`
 * from `@daoyuan/search/build` when the entries exceed the format's limits.
 */
export async function buildWorkshopDatasetSearch(
  datasetId: WikiDatasetId,
  entries: readonly WorkshopSearchEntry[],
): Promise<WorkshopDatasetSearch> {
  const documents = (scope: WorkshopSearchScope) => canonicalizeCatalogSearchDocuments(
    entries
      .filter(({ kind }) => kind === CATALOG_SEARCH_SCOPE_ENTRY_KIND[scope])
      .map(searchDocument),
  );
  const projected = WORKSHOP_SEARCH_SCOPES.map((scope) => ({ scope, documents: documents(scope) }));
  for (const { scope, documents: scopeDocuments } of projected) {
    const bytes = utf8.encode(canonicalizeJson(scopeDocuments)).byteLength;
    if (bytes > WORKSHOP_SEARCH_DOCUMENT_BYTES) {
      throw new SearchArtifactBudgetError(
        `${datasetId} holds ${bytes} bytes of ${scope} search documents, exceeding ${WORKSHOP_SEARCH_DOCUMENT_BYTES}`,
      );
    }
  }
  const scopes = [];
  for (const { scope, documents: scopeDocuments } of projected) {
    scopes.push({
      scope,
      ...await buildSearchScopeArtifacts(datasetId, scope, scopeDocuments, workshopSearchArtifactPolicy),
    });
  }
  const { manifestPayload, searchRevision } = await buildSearchManifest({
    sourceVersion: datasetId,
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
