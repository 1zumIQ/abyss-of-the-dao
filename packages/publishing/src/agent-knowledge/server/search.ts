import 'server-only';

import {
  agentKnowledgeSearchResponseCodec,
  agentKnowledgeSearchPageResponseCodec,
  agentKnowledgeEntryScopes,
  type AgentKnowledgeEntryScope,
  type AgentKnowledgeResult,
  type AgentKnowledgeSearchInput,
  type AgentKnowledgeSearchPageInput,
  type AgentKnowledgeSearchPageResponse,
  type AgentKnowledgeSearchResponse,
} from '@daoyuan/publishing/agent-knowledge/contracts';
import {
  decodeAgentKnowledgeSearchCursor,
  encodeAgentKnowledgeSearchCursor,
  matchesAgentKnowledgeSearchCursor,
  type AgentKnowledgeSearchCursor,
} from '@daoyuan/publishing/agent-knowledge/contracts';
import { characterPath } from '@daoyuan/content/character/routes';
import { wikiEntrySearchKey } from '@daoyuan/content/search/keys';
import { builtinWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import type { SearchUnavailableReason } from '@daoyuan/search/provider';

import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { LoreIndexData } from '@daoyuan/content/lore/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { CatalogSource } from '@daoyuan/data/server/catalog';
import {
  getServerCatalogSearchProvider,
  type CatalogSearchAssets,
} from '@daoyuan/data/search';
import { rankCatalogSearchItems } from '@daoyuan/search/ranking';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/** The catalog and the published search resources that knowledge search reads. */
export type AgentKnowledgeSearchSources = Readonly<{
  catalog: Pick<CatalogSource, 'loadDatasetIndex' | 'loadDatasetCharacter'> & Readonly<{
    getLoreIndexData(version: VersionKey): Promise<LoreIndexData>;
  }>;
  searchAssets: CatalogSearchAssets;
  /** Hears why a scope is searched by substring instead of its index. */
  onDegrade?: (error: unknown) => void;
}>;

/** One findable entry. Its result is read only once the entry is on the page an answer returns. */
type SearchCandidate = Readonly<{
  key: string;
  result: Effect.Effect<AgentKnowledgeResult, unknown>;
}>;

/** Everything one scope can find, before its search. */
type ScopeKnowledge = Readonly<{ generatedAt: string; candidates: readonly SearchCandidate[] }>;

export class WikiAgentKnowledgeSearchInvalidCursorError extends Error {
  readonly _tag = 'WikiAgentKnowledgeSearchInvalidCursorError';

  constructor(options?: ErrorOptions) {
    super('Invalid Wiki knowledge search continuation', options);
    this.name = 'WikiAgentKnowledgeSearchInvalidCursorError';
  }
}

export class WikiAgentKnowledgeSearchUnavailableError extends Error {
  readonly _tag = 'WikiAgentKnowledgeSearchUnavailableError';
  readonly reason: SearchUnavailableReason;

  constructor(reason: SearchUnavailableReason, options?: ErrorOptions) {
    super('Wiki Agent knowledge search is unavailable', options);
    this.name = 'WikiAgentKnowledgeSearchUnavailableError';
    this.reason = reason;
  }
}

type AgentCharacterSummarySource = Pick<
  CharacterRecord,
  | 'name'
  | 'aliases'
  | 'affiliation'
  | 'affiliations'
  | 'gender'
  | 'world'
  | 'realm'
  | 'realmTier'
>;

function projectCharacterResult(
  version: AgentKnowledgeSearchInput['version'],
  character: AgentCharacterSummarySource,
): AgentKnowledgeResult {
  return {
    kind: 'character',
    title: character.name,
    version,
    canonicalPath: characterPath(version, character.name),
    aliases: [...character.aliases],
    affiliation: character.affiliation,
    ...(character.affiliations
      ? { affiliations: [...character.affiliations] }
      : {}),
    gender: character.gender,
    world: character.world,
    realm: character.realm,
    realmTier: character.realmTier,
  };
}

/** Each scope's entries, projected to the public summary the Wiki's own lists show. */
const READ_SCOPE = {
  characters: (catalog, version) => portStep(() => catalog.loadDatasetIndex(version)).pipe(
    Effect.map(({ generatedAt, characters }) => ({
      generatedAt,
      candidates: characters.map(({ id }): SearchCandidate => ({
        key: wikiEntrySearchKey('character', builtinWikiEntryId(id)),
        result: portStep(() => catalog.loadDatasetCharacter(version, id)).pipe(
          Effect.map(({ character }) => projectCharacterResult(version, character)),
        ),
      })),
    })),
  ),
  lore: (catalog, version) => portStep(() => catalog.getLoreIndexData(version)).pipe(
    Effect.map(({ generatedAt, entries }) => ({
      generatedAt,
      candidates: entries.map((entry): SearchCandidate => ({
        key: wikiEntrySearchKey('lore', builtinWikiEntryId(entry.id)),
        result: Effect.succeed({
          kind: 'lore',
          title: entry.title,
          version,
          canonicalPath: loreEntryPath(version, entry),
          category: entry.category,
          keys: [...entry.keys],
        }),
      })),
    })),
  ),
} satisfies Record<AgentKnowledgeEntryScope, (
  catalog: AgentKnowledgeSearchSources['catalog'],
  version: VersionKey,
) => Effect.Effect<ScopeKnowledge, unknown>>;

const searchScope = Effect.fn('publishing.search-scope')(function* (
  sources: AgentKnowledgeSearchSources,
  scope: AgentKnowledgeEntryScope,
  input: AgentKnowledgeSearchInput,
  request?: Request,
) {
  const { generatedAt, candidates } = yield* READ_SCOPE[scope](sources.catalog, input.version);
  const provider = yield* portStep(() => getServerCatalogSearchProvider(sources.searchAssets, {
    sourceVersion: input.version,
    scope,
  }, candidates.map(({ key }) => key), request, sources.onDegrade));
  const outcome = yield* portStep(() => provider.search(
    input.query,
    request?.signal ?? new AbortController().signal,
  ));
  return { candidates, resource: { scope, generatedAt }, outcome };
});

const searchCatalogKnowledge = Effect.fn('publishing.search-catalog-knowledge')(function* (
  sources: AgentKnowledgeSearchSources,
  input: AgentKnowledgeSearchInput,
  request?: Request,
): Effect.fn.Return<Readonly<{
  ranked: SearchCandidate[];
  resources: AgentKnowledgeSearchCursor['resources'];
}>, unknown> {
  const scopeResults = yield* Effect.forEach(
    agentKnowledgeEntryScopes(input.scope),
    (scope) => searchScope(sources, scope, input, request),
    { concurrency: 'unbounded' },
  );
  const unavailable = scopeResults.flatMap(({ outcome }) => (outcome.status === 'unavailable' ? [outcome] : []));
  const refused = unavailable.find(({ reason }) => reason === 'stale-resource') ?? unavailable[0];
  if (refused) {
    return yield* Effect.fail(new WikiAgentKnowledgeSearchUnavailableError(refused.reason, { cause: refused.error }));
  }

  const candidates = scopeResults.flatMap(({ candidates: items }) => items);
  const hits = scopeResults.flatMap(({ outcome }) => (
    outcome.status === 'success' ? outcome.hits : []
  ));

  return {
    ranked: rankCatalogSearchItems(candidates, hits, ({ key }) => key),
    resources: scopeResults.flatMap(({ resource, outcome }) => (
      outcome.status === 'success' ? [{ ...resource, provider: outcome.provider }] : []
    )),
  };
});

const loadResults = (page: readonly SearchCandidate[]) => (
  Effect.forEach(page, ({ result }) => result, { concurrency: 'unbounded' })
);

function searchKnowledge(
  sources: AgentKnowledgeSearchSources,
  input: AgentKnowledgeSearchInput,
  request?: Request,
): Promise<AgentKnowledgeSearchResponse> {
  return runPromise(Effect.gen(function* () {
    const { ranked } = yield* searchCatalogKnowledge(sources, input, request);

    return agentKnowledgeSearchResponseCodec.encode({
      query: input.query,
      scope: input.scope,
      version: input.version,
      results: yield* loadResults(ranked.slice(0, input.limit)),
    });
  }));
}

function searchKnowledgePage(
  sources: AgentKnowledgeSearchSources,
  input: AgentKnowledgeSearchPageInput,
  request?: Request,
): Promise<AgentKnowledgeSearchPageResponse> {
  return runPromise(Effect.gen(function* () {
    let cursor: AgentKnowledgeSearchCursor | undefined;
    if (input.cursor !== undefined) {
      const encoded = input.cursor;
      cursor = yield* Effect.try({
        try: () => decodeAgentKnowledgeSearchCursor(encoded),
        // oxlint-disable-next-line daoyuan-errors/map-error-keeps-cause -- decode errors can quote the cursor, which carries the reader's search query.
        catch: () => new WikiAgentKnowledgeSearchInvalidCursorError(),
      });
      if (!matchesAgentKnowledgeSearchCursor(cursor, input)) {
        return yield* Effect.fail(new WikiAgentKnowledgeSearchInvalidCursorError());
      }
    }
    const [{ ranked, resources }, searchRevision] = yield* Effect.all([
      searchCatalogKnowledge(sources, input, request),
      portStep(() => sources.searchAssets.loadSearchRevision(input.version, request)),
    ], { concurrency: 'unbounded' });
    if (cursor && (
      cursor.searchRevision !== searchRevision
      || JSON.stringify(cursor.resources) !== JSON.stringify(resources)
    )) {
      return yield* Effect.fail(new WikiAgentKnowledgeSearchUnavailableError('stale-resource'));
    }
    const offset = cursor?.offset ?? 0;
    if (cursor && offset >= ranked.length) {
      return yield* Effect.fail(new WikiAgentKnowledgeSearchInvalidCursorError());
    }
    const nextOffset = offset + input.limit;
    return agentKnowledgeSearchPageResponseCodec.encode({
      query: input.query,
      scope: input.scope,
      version: input.version,
      results: yield* loadResults(ranked.slice(offset, nextOffset)),
      total: ranked.length,
      nextCursor: nextOffset < ranked.length
        ? encodeAgentKnowledgeSearchCursor({
            query: input.query,
            scope: input.scope,
            version: input.version,
            limit: input.limit,
            offset: nextOffset,
            searchRevision,
            resources,
          })
        : null,
    });
  }));
}

/** Ranked character and lore knowledge search over one catalog and its search resources. */
export function createAgentKnowledgeSearch(sources: AgentKnowledgeSearchSources) {
  return Object.freeze({
    search: (input: AgentKnowledgeSearchInput, request?: Request) => (
      searchKnowledge(sources, input, request)
    ),
    searchPage: (input: AgentKnowledgeSearchPageInput, request?: Request) => (
      searchKnowledgePage(sources, input, request)
    ),
  });
}

export type AgentKnowledgeSearch = ReturnType<typeof createAgentKnowledgeSearch>;
