import {
  buildSearchShards,
  buildSearchManifest,
  SearchArtifactBudgetError,
} from '@daoyuan/search/build';
import {
  canonicalizeCatalogSearchDocuments,
  type CatalogSearchDocument,
  type CatalogSearchScopeDescriptor,
} from '@daoyuan/search/contracts';
import { projectSearchDocument } from '@daoyuan/search/document';
import { CATALOG_SEARCH_SCOPE_ENTRY_KIND, wikiEntrySearchKey, WIKI_ENTRY_SEARCH_SCOPES } from '@daoyuan/content/search';
import {
  WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT,
  type WikiDatasetSearchReference,
  type WikiEntryDocument,
} from '@daoyuan/content/wiki-dataset';
import { CATALOG_SEARCH_ARTIFACT_KINDS } from '@daoyuan/search/resource';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import {
  WIKI_CHARACTER_FACET_FIELDS,
  type WikiCharacterFacets,
} from '@daoyuan/content/wiki-dataset/character-facets';
import {
  WORKSHOP_SEARCH_SOURCE,
  WORKSHOP_SEARCH_MAX_PREFIX,
  workshopSearchArtifactPolicy,
} from '@daoyuan/content/workshop-search';

/**
 * A search manifest keeps a timestamp outside its revision. The Workshop
 * index is a function of its documents alone, so the same documents must give
 * the same bytes: the timestamp is this constant.
 */
const WORKSHOP_SEARCH_GENERATED_AT = '1970-01-01T00:00:00.000Z';

/**
 * Maximum canonical document bytes per leaf before splitting. A native index
 * measures about ten times its documents (3.3 MB from
 * 317 kB for the v55 characters), so this keeps it inside the format's 8 MiB
 * and refuses oversized Workshop content before the publication step spends
 * the memory and CPU of building an index. A summary-sized document measures
 * about 0.8 kB with its pinyin fields, so a shard admits roughly 800 entries
 * (measured 2026-11-11: 1,000 such documents gave 791 kB of documents and a
 * 3.5 MB native index, built in 0.9 s of CPU on a laptop).
 */
export const WORKSHOP_SEARCH_DOCUMENT_BYTES = 640 * 1_024;

export type WorkshopSearchEntry = Pick<
  WikiEntryDocument,
  'id' | 'kind' | 'title' | 'aliases' | 'keywords' | 'summary'
> & Readonly<{ category?: string; facets?: WikiCharacterFacets; extras?: Readonly<Record<string, string>> }>;

export type WorkshopSearch = Readonly<{
  /** Bytes of the search manifest. */
  manifest: string;
  searchRevision: `sha256:${string}`;
  failures: readonly string[];
  /** One artifact per scope and kind, as a catalog references them. */
  artifacts: readonly Readonly<{
    scope: string;
    kind: WikiDatasetSearchReference['kind'];
    /** SHA-256 of `bytes`, the artifact's resource revision. */
    revision: string;
    /** Absent when a verified descriptor reuses the previous publication. */
    bytes?: string;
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

export async function buildWorkshopSearch(
  entries: readonly WorkshopSearchEntry[],
  previous: Readonly<Record<string, CatalogSearchScopeDescriptor>> = {},
): Promise<WorkshopSearch> {
  const groups = [];
  const failures: string[] = [];
  for (const scope of WIKI_ENTRY_SEARCH_SCOPES) {
    const documents = canonicalizeCatalogSearchDocuments(entries
      .filter((entry) => entry.kind === CATALOG_SEARCH_SCOPE_ENTRY_KIND[scope])
      .map(searchDocument));
    try {
      const leaves = await buildSearchShards({
        sourceVersion: WORKSHOP_SEARCH_SOURCE,
        scope,
        documents,
        documentBytes: WORKSHOP_SEARCH_DOCUMENT_BYTES,
        maxDepth: WORKSHOP_SEARCH_MAX_PREFIX,
        previous,
        policy: workshopSearchArtifactPolicy,
      });
      groups.push({ scope, leaves });
    } catch (error) {
      if (!(error instanceof SearchArtifactBudgetError)) throw error;
      failures.push(`${scope}: ${error.message}`);
    }
  }

  for (;;) {
    const leaves = groups.flatMap((group) => group.leaves);
    try {
      const { manifestPayload, searchRevision } = await buildSearchManifest({
        sourceVersion: WORKSHOP_SEARCH_SOURCE,
        generatedAt: WORKSHOP_SEARCH_GENERATED_AT,
        scopes: Object.fromEntries(leaves.map(({ name, descriptor }) => [name, descriptor])),
        policy: workshopSearchArtifactPolicy,
      });
      const artifacts = leaves.flatMap(({ name, descriptor, payloads }) =>
        CATALOG_SEARCH_ARTIFACT_KINDS.map((artifact) => ({
          scope: name,
          kind: WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT[artifact],
          revision: descriptor.artifacts[artifact].sha256.slice('sha256:'.length),
          bytes: payloads?.[artifact].bytes,
        })).sort((left, right) => compareUtf16CodeUnits(left.kind, right.kind)));
      return { manifest: manifestPayload.bytes, searchRevision, artifacts, failures };
    } catch (error) {
      if (!(error instanceof SearchArtifactBudgetError)) throw error;
      // A manifest can also exceed its own budget. Keep the smaller kind available.
      const omitted = groups.sort((a, b) => b.leaves.length - a.leaves.length).shift();
      if (!omitted) throw error;
      failures.push(`${omitted.scope}: ${error.message}`);
    }
  }
}
