import 'server-only';

import {
  agentKnowledgeSearchResponseCodec,
  agentKnowledgeSearchPageResponseCodec,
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
import { wikiEntrySearchKey } from '@daoyuan/content/search';
import { builtinWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import type { SearchHit } from '@daoyuan/search/ranking';

import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { CharacterData } from '@daoyuan/content/character/domain';
import type { LoreIndexData } from '@daoyuan/content/lore/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import {
  getServerCatalogSearchProvider,
  type CatalogSearchAssets,
} from '@daoyuan/data/search';
import {
  rankCatalogSearchItems,
} from '@daoyuan/search/ranking';

/** The catalog and the published search resources that knowledge search reads. */
export type AgentKnowledgeSearchSources = Readonly<{
  catalog: Readonly<{
    getVersionDataset(version: VersionKey): Promise<CharacterData>;
    getLoreIndexData(version: VersionKey): Promise<LoreIndexData>;
  }>;
  searchAssets: CatalogSearchAssets;
}>;

type SearchCandidate = Readonly<{
  key: string;
  result: AgentKnowledgeResult;
}>;

type ScopeSearchResult = Readonly<{
  candidates: readonly SearchCandidate[];
  resource: Readonly<{ scope: 'characters' | 'lore'; generatedAt: string }>;
  outcome:
    | Readonly<{
        status: 'success';
        provider: 'orama' | 'substring';
        hits: readonly SearchHit<string, 'orama' | 'substring'>[];
      }>
    | Readonly<{
        status: 'unavailable';
        reason: 'stale-resource' | 'provider-failed';
      }>;
}>;

export class WikiAgentKnowledgeSearchInvalidCursorError extends Error {
  constructor(options?: ErrorOptions) {
    super('Invalid Wiki knowledge search continuation', options);
    this.name = 'WikiAgentKnowledgeSearchInvalidCursorError';
  }
}

export class WikiAgentKnowledgeSearchUnavailableError extends Error {
  readonly reason: 'stale-resource' | 'provider-failed';

  constructor(reason: 'stale-resource' | 'provider-failed', options?: ErrorOptions) {
    super('Wiki Agent knowledge search is unavailable', options);
    this.name = 'WikiAgentKnowledgeSearchUnavailableError';
    this.reason = reason;
  }
}

type AgentCharacterSummarySource = Pick<
  CharacterRecord,
  | 'id'
  | 'name'
  | 'aliases'
  | 'affiliation'
  | 'affiliations'
  | 'gender'
  | 'world'
  | 'realm'
  | 'realmTier'
>;

function projectCharacterCandidate(
  version: AgentKnowledgeSearchInput['version'],
  character: AgentCharacterSummarySource,
): SearchCandidate {
  return {
    key: wikiEntrySearchKey('character', builtinWikiEntryId(character.id)),
    result: {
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
    },
  };
}

async function searchCharacters(
  sources: AgentKnowledgeSearchSources,
  input: AgentKnowledgeSearchInput,
  request?: Request,
): Promise<ScopeSearchResult> {
  // This uses the pure character dataset owner and projects the same public
  // summary fields as Gallery. It deliberately does not import gallery-data,
  // whose optional featured row owns Applause/Redis composition.
  const dataset = await sources.catalog.getVersionDataset(input.version);
  const candidates = dataset.characters.map((character) => (
    projectCharacterCandidate(input.version, character)
  ));
  const provider = await getServerCatalogSearchProvider(sources.searchAssets, {
    sourceVersion: input.version,
    scope: 'characters',
  }, candidates.map(({ key }) => key), request);
  return {
    candidates,
    resource: { scope: 'characters', generatedAt: dataset.generatedAt },
    outcome: await provider.search(
      input.query,
      request?.signal ?? new AbortController().signal,
    ),
  };
}

async function searchLore(
  sources: AgentKnowledgeSearchSources,
  input: AgentKnowledgeSearchInput,
  request?: Request,
): Promise<ScopeSearchResult> {
  const index = await sources.catalog.getLoreIndexData(input.version);
  const candidates: SearchCandidate[] = index.entries.map((entry) => ({
    key: wikiEntrySearchKey('lore', builtinWikiEntryId(entry.id)),
    result: {
      kind: 'lore',
      title: entry.title,
      version: input.version,
      canonicalPath: loreEntryPath(input.version, entry),
      category: entry.category,
      keys: [...entry.keys],
    },
  }));
  const provider = await getServerCatalogSearchProvider(sources.searchAssets, {
    sourceVersion: input.version,
    scope: 'lore',
  }, candidates.map(({ key }) => key), request);
  return {
    candidates,
    resource: { scope: 'lore', generatedAt: index.generatedAt },
    outcome: await provider.search(
      input.query,
      request?.signal ?? new AbortController().signal,
    ),
  };
}

async function searchCatalogKnowledge(
  sources: AgentKnowledgeSearchSources,
  input: AgentKnowledgeSearchInput,
  request?: Request,
): Promise<Readonly<{
  results: AgentKnowledgeResult[];
  resources: AgentKnowledgeSearchCursor['resources'];
}>> {
  const searches: Promise<ScopeSearchResult>[] = [];
  if (input.scope === 'characters' || input.scope === 'all') {
    searches.push(searchCharacters(sources, input, request));
  }
  if (input.scope === 'lore' || input.scope === 'all') {
    searches.push(searchLore(sources, input, request));
  }
  const scopeResults = await Promise.all(searches);
  const unavailable = scopeResults.find(
    ({ outcome }) => outcome.status === 'unavailable'
      && outcome.reason === 'stale-resource',
  ) ?? scopeResults.find(({ outcome }) => outcome.status === 'unavailable');
  if (unavailable?.outcome.status === 'unavailable') {
    throw new WikiAgentKnowledgeSearchUnavailableError(
      unavailable.outcome.reason,
    );
  }

  const candidates = scopeResults.flatMap(({ candidates: items }) => items);
  const hits = scopeResults.flatMap(({ outcome }) => (
    outcome.status === 'success' ? outcome.hits : []
  ));
  const results = rankCatalogSearchItems(
    candidates,
    hits,
    ({ key }) => key,
  ).map(({ result }) => result);

  return {
    results,
    resources: scopeResults.flatMap(({ resource, outcome }) => (
      outcome.status === 'success' ? [{ ...resource, provider: outcome.provider }] : []
    )),
  };
}

async function searchKnowledge(
  sources: AgentKnowledgeSearchSources,
  input: AgentKnowledgeSearchInput,
  request?: Request,
): Promise<AgentKnowledgeSearchResponse> {
  const { results } = await searchCatalogKnowledge(sources, input, request);

  return agentKnowledgeSearchResponseCodec.encode({
    query: input.query,
    scope: input.scope,
    version: input.version,
    results: results.slice(0, input.limit),
  });
}

async function searchKnowledgePage(
  sources: AgentKnowledgeSearchSources,
  input: AgentKnowledgeSearchPageInput,
  request?: Request,
): Promise<AgentKnowledgeSearchPageResponse> {
  let cursor: AgentKnowledgeSearchCursor | undefined;
  if (input.cursor !== undefined) {
    try {
      cursor = decodeAgentKnowledgeSearchCursor(input.cursor);
    } catch {
      // eslint-disable-next-line daoyuan-errors/caught-error-cause -- decode errors can quote the cursor, which carries the reader's search query.
      throw new WikiAgentKnowledgeSearchInvalidCursorError();
    }
    if (!matchesAgentKnowledgeSearchCursor(cursor, input)) {
      throw new WikiAgentKnowledgeSearchInvalidCursorError();
    }
  }
  const [{ results, resources }, searchRevision] = await Promise.all([
    searchCatalogKnowledge(sources, input, request),
    sources.searchAssets.loadSearchRevision(input.version, request),
  ]);
  if (cursor && (
    cursor.searchRevision !== searchRevision
    || JSON.stringify(cursor.resources) !== JSON.stringify(resources)
  )) {
    throw new WikiAgentKnowledgeSearchUnavailableError('stale-resource');
  }
  const offset = cursor?.offset ?? 0;
  if (cursor && offset >= results.length) {
    throw new WikiAgentKnowledgeSearchInvalidCursorError();
  }
  const nextOffset = offset + input.limit;
  return agentKnowledgeSearchPageResponseCodec.encode({
    query: input.query,
    scope: input.scope,
    version: input.version,
    results: results.slice(offset, nextOffset),
    total: results.length,
    nextCursor: nextOffset < results.length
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
