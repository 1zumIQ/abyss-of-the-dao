import 'server-only';

import {
  agentKnowledgeSearchResponseCodec,
  type AgentKnowledgeResult,
  type AgentKnowledgeSearchInput,
  type AgentKnowledgeSearchResponse,
} from '@daoyuan/catalog/agent-knowledge';
import { characterPath } from '@daoyuan/catalog/character/routes';
import { loreEntryPath } from '@daoyuan/catalog/lore/routes';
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
  outcome:
    | Readonly<{
        status: 'success';
        hits: readonly SearchHit<string, 'orama' | 'substring'>[];
      }>
    | Readonly<{
        status: 'unavailable';
        reason: 'stale-resource' | 'provider-failed';
      }>;
}>;

export class WikiAgentKnowledgeSearchUnavailableError extends Error {
  readonly reason: 'stale-resource' | 'provider-failed';

  constructor(reason: 'stale-resource' | 'provider-failed') {
    super('Wiki Agent knowledge search is unavailable');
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
    outcome: await provider.search(
      input.query,
      request?.signal ?? new AbortController().signal,
    ),
  };
}

export async function searchWikiAgentCatalogKnowledge(
  input: AgentKnowledgeSearchInput,
  request?: Request,
): Promise<AgentKnowledgeSearchResponse> {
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
  ).slice(0, input.limit).map(({ result }) => result);

  return agentKnowledgeSearchResponseCodec.encode({
    query: input.query,
    scope: input.scope,
    version: input.version,
    results,
  });
}
