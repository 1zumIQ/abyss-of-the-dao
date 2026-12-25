import 'server-only';

import { normalizeRegisteredVersionKey, type ConcreteVersionKey } from '@daoyuan/content/versioning';
import { CATALOG_SEARCH_SCOPES } from '@daoyuan/content/search/keys';
import { WIKI_RESOURCE_REVISION_SOURCE } from '@daoyuan/content/wiki-dataset';
import { WIKI_SEARCH_SCOPE_SOURCE } from '@daoyuan/content/wiki-dataset/identity';
import type { CatalogSearchManifest } from '@daoyuan/search/contracts';
import {
  CATALOG_SEARCH_ARTIFACT_KINDS,
  type CatalogSearchArtifactKind,
  type CatalogSearchResource,
} from '@daoyuan/search/resource';

import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { matchesIfMatch, matchesIfNoneMatch } from '@daoyuan/cache/if-none-match';
export type { CatalogSearchAssets } from '@daoyuan/data/search';

/**
 * The verified search resources of one Dataset, as a URL token names them:
 * each artifact's bytes are the ones its verified manifest binds.
 */
export type SearchResources = Readonly<{
  loadManifest(request?: Request): Promise<Readonly<{
    manifest: CatalogSearchManifest;
    resource: CatalogSearchResource;
  }>>;
  loadArtifact(
    scope: string,
    kind: CatalogSearchArtifactKind,
    request?: Request,
    manifest?: CatalogSearchManifest,
  ): Promise<CatalogSearchResource>;
}>;

/**
 * The search resources a URL token names: their resources, `410` when the
 * token names resources that are no longer published, or `404` when it names
 * no resources of the route's kind or requested scope.
 */
export type SearchResourceLocator = (token: string, scope?: string) => Promise<SearchResources | 404 | 410>;

/** The same for a builtin version route, whose URL also names the version. */
export type CatalogSearchResourceLocator = (
  version: ConcreteVersionKey,
  token: string,
) => ReturnType<SearchResourceLocator>;

const IMMUTABLE_CACHE_CONTROL =
  'public, max-age=31536000, immutable, no-transform';
const NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'CDN-Cache-Control': 'no-store',
});
// A token is a Dataset manifest revision or a Workshop search manifest
// revision: each is a resource revision.
const MANIFEST_RESOURCE = new RegExp(
  `^manifest\\.(${WIKI_RESOURCE_REVISION_SOURCE})\\.json$`,
  'u',
);
const ARTIFACT_RESOURCE = new RegExp(
  `^(${WIKI_SEARCH_SCOPE_SOURCE})\\.(${CATALOG_SEARCH_ARTIFACT_KINDS.join('|')})\\.(${WIKI_RESOURCE_REVISION_SOURCE})\\.json$`,
  'u',
);
type SearchResourceTarget =
  | Readonly<{ token: string; kind: 'manifest' }>
  | Readonly<{
      token: string;
      kind: 'artifact';
      scope: string;
      artifact: CatalogSearchArtifactKind;
    }>;

function parseSearchResource(resource: string, acceptsScope: (scope: string) => boolean): SearchResourceTarget | null {
  const manifest = MANIFEST_RESOURCE.exec(resource);
  if (manifest?.[1]) {
    return { token: manifest[1], kind: 'manifest' };
  }
  const artifact = ARTIFACT_RESOURCE.exec(resource);
  if (artifact?.[1] && artifact[2] && artifact[3] && acceptsScope(artifact[1])) {
    return {
      token: artifact[3],
      kind: 'artifact',
      scope: artifact[1],
      artifact: artifact[2] as CatalogSearchArtifactKind,
    };
  }
  return null;
}

function unavailable(status: 404 | 410): Response {
  return new Response(null, { status, headers: NO_STORE_HEADERS });
}

function resourceEtag(sha256: string): string {
  return `"${sha256}"`;
}

function resourceHeaders(sha256: string): HeadersInit {
  return {
    'Cache-Control': IMMUTABLE_CACHE_CONTROL,
    'CDN-Cache-Control': IMMUTABLE_CACHE_CONTROL,
    'Content-Type': 'application/json; charset=utf-8',
    ETag: resourceEtag(sha256),
  };
}

/**
 * One immutable search resource of a Dataset with these search scopes, named
 * by its URL token. A token's bytes never change, so the response is
 * immutable; a token that no longer names published resources answers `410`.
 */
export function getSearchResourceResponse(
  locate: SearchResourceLocator,
  acceptsScope: (scope: string) => boolean,
  resourceInput: unknown,
  request?: Request,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const target = typeof resourceInput === 'string'
      ? parseSearchResource(resourceInput, acceptsScope)
      : null;
    if (!target) return unavailable(404);

    const resources = yield* portStep(() => locate(target.token, target.kind === 'artifact' ? target.scope : undefined));
    if (resources === 404 || resources === 410) return unavailable(resources);

    const ifMatch = request?.headers.get('If-Match') ?? null;
    const ifNoneMatch = request?.headers.get('If-None-Match') ?? null;
    // The verified manifest binds each artifact's exact bytes. A matching
    // validator needs this verified identity, without downloading the artifact.
    const loadedManifest = target.kind === 'manifest' || ifMatch !== null || ifNoneMatch !== null
      ? (yield* portStep(() => resources.loadManifest(request)))
      : undefined;
    if (loadedManifest) {
      const sha256 = target.kind === 'manifest'
        ? loadedManifest.resource.sha256
        : loadedManifest.manifest.data.scopes[target.scope]!.artifacts[target.artifact].sha256;
      if (ifMatch !== null && !matchesIfMatch(ifMatch, resourceEtag(sha256))) {
        return new Response(null, { status: 412, headers: NO_STORE_HEADERS });
      }
      if (matchesIfNoneMatch(ifNoneMatch, resourceEtag(sha256))) {
        return new Response(null, { status: 304, headers: resourceHeaders(sha256) });
      }
    }

    const resource = target.kind === 'manifest'
      ? loadedManifest!.resource
      : (yield* portStep(() => resources.loadArtifact(target.scope, target.artifact, request, loadedManifest?.manifest)));
    return new Response(request?.method === 'HEAD' ? null : resource.bytes, {
      headers: resourceHeaders(resource.sha256),
    });
  }));
}

/** One search resource of a builtin version, named by its version and URL token. */
export function getCatalogSearchResourceResponse(
  locate: CatalogSearchResourceLocator,
  versionInput: unknown,
  resourceInput: unknown,
  request?: Request,
): Promise<Response> {
  return runPromise(portStep(() => {
    const version = normalizeRegisteredVersionKey(versionInput);
    if (!version) return unavailable(404);
    return getSearchResourceResponse((token) => locate(version, token), (scope) => CATALOG_SEARCH_SCOPES.some((allowed) => allowed === scope), resourceInput, request);
  }));
}
