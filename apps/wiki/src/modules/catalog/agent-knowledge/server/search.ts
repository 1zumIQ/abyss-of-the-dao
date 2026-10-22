import 'server-only';

import {
  agentKnowledgeSearchResponseCodec,
  agentKnowledgeSearchPageResponseCodec,
  decodeAgentKnowledgeSearchCursor,
  encodeAgentKnowledgeSearchCursor,
  matchesAgentKnowledgeSearchCursor,
  type AgentKnowledgeResult,
  type AgentKnowledgeSearchCursor,
  type AgentKnowledgeSearchInput,
  type AgentKnowledgeSearchPageInput,
  type AgentKnowledgeSearchPageResponse,
  type AgentKnowledgeSearchResponse,
} from '@daoyuan/catalog/agent-knowledge';
import { characterPath } from '@daoyuan/catalog/character/routes';
import { loreEntryPath } from '@daoyuan/catalog/lore/routes';
import { catalogSearchRevisions } from '@daoyuan/catalog-data/search-metadata';
import type { SearchHit } from '@daoyuan/search/ranking';

import { getVersionDataset } from '@/modules/catalog/character/query';
import type { GalleryCharacter } from '@/modules/catalog/gallery/contracts';
import { getLoreIndexData } from '@/modules/catalog/lore/query';
import {
  getServerWikiCatalogSearchProvider,
} from '@/modules/catalog/search/server/provider';
import {
  rankCatalogSearchItems,
} from '@/modules/catalog/search/core/ranking';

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
  GalleryCharacter,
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
    key: `character:${character.id}`,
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
  input: AgentKnowledgeSearchInput,
  request?: Request,
): Promise<ScopeSearchResult> {
  // This uses the pure character dataset owner and projects the same public
  // summary fields as Gallery. It deliberately does not import gallery-data,
  // whose optional featured row owns Applause/Redis composition.
  const dataset = await getVersionDataset(input.version);
  const candidates = dataset.characters.map((character) => (
    projectCharacterCandidate(input.version, character)
  ));
  const provider = getServerWikiCatalogSearchProvider({
    sourceVersion: input.version,
    generatedAt: dataset.generatedAt,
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
  input: AgentKnowledgeSearchInput,
  request?: Request,
): Promise<ScopeSearchResult> {
  const index = await getLoreIndexData(input.version);
  const candidates: SearchCandidate[] = index.entries.map((entry) => ({
    key: `lore:${entry.id}`,
    result: {
      kind: 'lore',
      title: entry.title,
      version: input.version,
      canonicalPath: loreEntryPath(input.version, entry),
      category: entry.category,
      keys: [...entry.keys],
    },
  }));
  const provider = getServerWikiCatalogSearchProvider({
    sourceVersion: input.version,
    generatedAt: index.generatedAt,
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
  input: AgentKnowledgeSearchInput,
  request?: Request,
): Promise<Readonly<{
  results: AgentKnowledgeResult[];
  resources: AgentKnowledgeSearchCursor['resources'];
}>> {
  const searches: Promise<ScopeSearchResult>[] = [];
  if (input.scope === 'characters' || input.scope === 'all') {
    searches.push(searchCharacters(input, request));
  }
  if (input.scope === 'lore' || input.scope === 'all') {
    searches.push(searchLore(input, request));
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

export async function searchWikiAgentCatalogKnowledge(
  input: AgentKnowledgeSearchInput,
  request?: Request,
): Promise<AgentKnowledgeSearchResponse> {
  const { results } = await searchCatalogKnowledge(input, request);

  return agentKnowledgeSearchResponseCodec.encode({
    query: input.query,
    scope: input.scope,
    version: input.version,
    results: results.slice(0, input.limit),
  });
}

export async function searchWikiAgentCatalogKnowledgePage(
  input: AgentKnowledgeSearchPageInput,
  request?: Request,
): Promise<AgentKnowledgeSearchPageResponse> {
  let cursor: AgentKnowledgeSearchCursor | undefined;
  if (input.cursor !== undefined) {
    try {
      cursor = decodeAgentKnowledgeSearchCursor(input.cursor);
    } catch {
      throw new WikiAgentKnowledgeSearchInvalidCursorError();
    }
    if (!matchesAgentKnowledgeSearchCursor(cursor, input)) {
      throw new WikiAgentKnowledgeSearchInvalidCursorError();
    }
  }
  const { results, resources } = await searchCatalogKnowledge(input, request);
  const searchRevision = catalogSearchRevisions[input.version];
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
