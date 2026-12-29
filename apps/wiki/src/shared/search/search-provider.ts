'use client';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { SearchResourceUnavailableError } from '@daoyuan/search/provider';
import { WORKSHOP_SEARCH_SOURCE } from '@daoyuan/content/search/keys';
import {
  decodeSearchArtifactResources,
  getArtifactSearchProvider,
  resetArtifactSearchProvider,
  type ArtifactSearchProvider,
} from '@daoyuan/search/artifacts-provider';
export type { ArtifactSearchProvider as WikiCatalogSearchProvider } from '@daoyuan/search/artifacts-provider';

import { identifyResponse, reportWikiCatalogReadFailure, WikiCatalogDataError } from '@/shared/catalog/http';
import type { CatalogSearchSession } from './search-session';
import {
  catalogSearchPolicyOf,
  catalogSearchResourcePath,
  SEARCH_DATASET_HEADER,
  type CatalogSearchIdentity,
} from './search-source';

export type { CatalogSearchIdentity } from './search-source';

type SearchResourceSession = Pick<CatalogSearchSession, 'searchRevision' | 'token'>;

function createBrowserResourceReader(
  identity: CatalogSearchIdentity,
  token: string,
): Parameters<typeof decodeSearchArtifactResources>[2] {
  return (kind, scope, artifact) => runPromise(Effect.gen(function* () {
    const resource = kind === 'manifest' ? kind : `${scope}.${kind}` as const;
    const digest = identity.sourceVersion === WORKSHOP_SEARCH_SOURCE ? undefined : artifact?.sha256;
    const response = yield* Effect.mapError(
      portStep(() => fetch(catalogSearchResourcePath(identity.sourceVersion, resource, digest ?? token), {
        credentials: 'omit',
        ...(digest && { headers: { [SEARCH_DATASET_HEADER]: token } }),
      })),
      (cause) => new WikiCatalogDataError('request-failed', 'Catalog search resource request failed', null, { cause }),
    );
    if (response.status === 410) {
      return yield* Effect.fail(new SearchResourceUnavailableError(
        'stale-resource',
        'Catalog search resources are no longer published',
      ));
    }
    const refuse = (reason: 'http-status' | 'response-interrupted', options?: ErrorOptions) => {
      const error = new WikiCatalogDataError(reason, 'Catalog search resource is unavailable', response.status, options);
      identifyResponse(error, response);
      return error;
    };
    if (!response.ok) return yield* Effect.fail(refuse('http-status'));
    const bytes = yield* Effect.mapError(
      portStep(() => response.arrayBuffer()),
      (cause) => refuse('response-interrupted', { cause }),
    );
    return new Uint8Array(bytes);
  }));
}

/** The browser provider of the resources a page's search session names. */
export function getWikiCatalogSearchProvider(
  identity: CatalogSearchIdentity,
  session: SearchResourceSession,
  expectedKeys: readonly string[],
): ArtifactSearchProvider {
  const policy = catalogSearchPolicyOf(identity.sourceVersion);
  return getArtifactSearchProvider({
    identity,
    revision: session.searchRevision,
    token: session.token,
    expectedKeys,
    policy,
    resources: decodeSearchArtifactResources(
      identity, policy, createBrowserResourceReader(identity, session.token),
    ),
    // The visitor still gets an answer, by substring; the unusable index is a failure.
    onDegrade: (error) => reportWikiCatalogReadFailure(error, { resource: 'search', degraded: true, ...identity }),
  });
}

export function resetWikiCatalogSearchProvider(
  identity: CatalogSearchIdentity,
  session: SearchResourceSession,
): void {
  resetArtifactSearchProvider(identity, session.searchRevision, session.token);
}
