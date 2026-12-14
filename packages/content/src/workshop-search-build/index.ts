import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';

import { runPromise } from '@daoyuan/effect-kit/run';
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
import type { CatalogSearchArtifactKind } from '@daoyuan/search/resource';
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

// Keep the working index small enough to build and restore in a Worker.
const WORKSHOP_SEARCH_TARGET_BYTES = 160 * 1_024;
// An indivisible leaf retains the existing publication limit.
export const WORKSHOP_SEARCH_DOCUMENT_BYTES = 640 * 1_024;
// Catalog references have always listed the document set before the native index.
const artifactKinds = ['legacy', 'orama'] as const satisfies readonly CatalogSearchArtifactKind[];

export type WorkshopSearchEntry = Pick<
  WikiEntryDocument,
  'id' | 'kind' | 'title' | 'aliases' | 'keywords' | 'summary'
> & Readonly<{ category?: string; facets?: WikiCharacterFacets; extras?: Readonly<Record<string, string>> }>;

type ArtifactReference = Readonly<{
  scope: string;
  kind: WikiDatasetSearchReference['kind'];
  revision: string;
}>;
export type WorkshopSearchArtifact = ArtifactReference & Readonly<{ bytes: string }>;

export type WorkshopSearch = Readonly<{
  /** Bytes of the search manifest. */
  manifest: string;
  searchRevision: `sha256:${string}`;
  failures: readonly string[];
  artifacts: readonly ArtifactReference[];
}>;

function artifactReference(scope: string, kind: CatalogSearchArtifactKind, sha256: string): ArtifactReference {
  return { scope, kind: WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT[kind], revision: sha256.slice('sha256:'.length) };
}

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
      // A record keeps the key order its source stored it in (PostgreSQL's JSONB
      // orders keys by length), so extras are searched in key order.
      ...Object.entries(entry.extras ?? {})
        .sort(([left], [right]) => compareUtf16CodeUnits(left, right))
        .map(([, value]) => value),
    ],
    content: entry.summary,
  });
}

export function buildWorkshopSearch(
  entries: readonly WorkshopSearchEntry[],
  previous: Readonly<Record<string, CatalogSearchScopeDescriptor>>,
  writeArtifacts: (artifacts: readonly WorkshopSearchArtifact[]) => Promise<void>,
): Promise<WorkshopSearch> {
  return runPromise(Effect.gen(function* () {
    const groups = [];
    const failures: string[] = [];
    for (const scope of WIKI_ENTRY_SEARCH_SCOPES) {
      const documents = canonicalizeCatalogSearchDocuments(entries
        .filter((entry) => entry.kind === CATALOG_SEARCH_SCOPE_ENTRY_KIND[scope])
        .map(searchDocument));
      const built = yield* Effect.result(buildSearchShards({
        sourceVersion: WORKSHOP_SEARCH_SOURCE,
        scope,
        documents,
        targetBytes: WORKSHOP_SEARCH_TARGET_BYTES,
        documentBytes: WORKSHOP_SEARCH_DOCUMENT_BYTES,
        maxDepth: WORKSHOP_SEARCH_MAX_PREFIX,
        previous,
        policy: workshopSearchArtifactPolicy,
        writeShard: (name, payloads) => writeArtifacts(artifactKinds.map((kind) => ({
          ...artifactReference(name, kind, payloads[kind].sha256), bytes: payloads[kind].bytes,
        }))),
      }).pipe(Effect.catchDefect(Effect.fail)));
      if (Result.isSuccess(built)) {
        groups.push({ scope, leaves: built.success });
        continue;
      }
      const error = built.failure;
      if (!(error instanceof SearchArtifactBudgetError)) return yield* Effect.fail(error);
      failures.push(`${scope}: ${error.message}`);
    }

    for (;;) {
      const leaves = groups.flatMap((group) => group.leaves);
      const built = yield* Effect.result(buildSearchManifest({
        sourceVersion: WORKSHOP_SEARCH_SOURCE,
        generatedAt: WORKSHOP_SEARCH_GENERATED_AT,
        scopes: Object.fromEntries(leaves.map(({ name, descriptor }) => [name, descriptor])),
        policy: workshopSearchArtifactPolicy,
      }).pipe(Effect.catchDefect(Effect.fail)));
      if (Result.isSuccess(built)) {
        const { manifestPayload, searchRevision } = built.success;
        const artifacts = leaves.flatMap(({ name, descriptor }) => artifactKinds.map((kind) =>
          artifactReference(name, kind, descriptor.artifacts[kind].sha256)));
        return { manifest: manifestPayload.bytes, searchRevision, artifacts, failures };
      }
      const error = built.failure;
      if (!(error instanceof SearchArtifactBudgetError)) return yield* Effect.fail(error);
      // A manifest can also exceed its own budget. Keep the smaller kind available.
      const omitted = groups.sort((a, b) => b.leaves.length - a.leaves.length).shift();
      if (!omitted) return yield* Effect.fail(error);
      failures.push(`${omitted.scope}: ${error.message}`);
    }
  }));
}
