import 'server-only';

import { normalizeRegisteredVersionKey, type ConcreteVersionKey } from '@daoyuan/content/versioning';
import type { CatalogSearchScope } from '@daoyuan/content/search';

import type { CatalogSearchAssets } from '@daoyuan/data/search';
export type { CatalogSearchAssets } from '@daoyuan/data/search';

/**
 * The search resources a URL token names for a version: their assets, `410`
 * when the token names resources that are no longer published, or `404`
 * when it names resources of something other than that version.
 */
export type CatalogSearchResourceLocator = (
  version: ConcreteVersionKey,
  token: string,
) => Promise<CatalogSearchAssets | 404 | 410>;

/** Resources whose token is the search revision they carry, as deployment assets name them. */
export function createRevisionSearchResourceLocator(assets: CatalogSearchAssets): CatalogSearchResourceLocator {
  return async (version, token) => (
    await assets.loadSearchRevision(version) === `sha256:${token}` ? assets : 410
  );
}

const IMMUTABLE_CACHE_CONTROL =
  'public, max-age=31536000, immutable, no-transform';
const NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'CDN-Cache-Control': 'no-store',
});
const REVISION_PATTERN = '[a-f0-9]{64}';
const MANIFEST_RESOURCE = new RegExp(
  `^manifest\\.(${REVISION_PATTERN})\\.json$`,
  'u',
);
const ARTIFACT_RESOURCE = new RegExp(
  `^(characters|lore|fortunes)\\.(orama|legacy)\\.(${REVISION_PATTERN})\\.json$`,
  'u',
);
const ENTITY_TAG = '(?:W/)?"[\\x21\\x23-\\x7e\\x80-\\xff]*"';
const ENTITY_TAG_LIST = new RegExp(`^${ENTITY_TAG}(?:[ \\t]*,[ \\t]*${ENTITY_TAG})*$`, 'u');

type SearchResourceTarget =
  | Readonly<{ token: string; kind: 'manifest' }>
  | Readonly<{
      token: string;
      kind: 'artifact';
      scope: CatalogSearchScope;
      artifact: 'orama' | 'legacy';
    }>;

function parseSearchResource(resource: string): SearchResourceTarget | null {
  const manifest = MANIFEST_RESOURCE.exec(resource);
  if (manifest?.[1]) {
    return { token: manifest[1], kind: 'manifest' };
  }
  const artifact = ARTIFACT_RESOURCE.exec(resource);
  if (artifact?.[1] && artifact[2] && artifact[3]) {
    return {
      token: artifact[3],
      kind: 'artifact',
      scope: artifact[1] as CatalogSearchScope,
      artifact: artifact[2] as 'orama' | 'legacy',
    };
  }
  return null;
}

function unavailable(status: 404 | 410): Response {
  return new Response(null, { status, headers: NO_STORE_HEADERS });
}

function resourceHeaders(sha256: string): HeadersInit {
  return {
    'Cache-Control': IMMUTABLE_CACHE_CONTROL,
    'CDN-Cache-Control': IMMUTABLE_CACHE_CONTROL,
    'Content-Type': 'application/json; charset=utf-8',
    ETag: `"${sha256}"`,
  };
}

function matchesResourceEtag(value: string, sha256: string, comparison: 'strong' | 'weak'): boolean {
  const header = value.trim();
  if (header === '*') return true;
  if (!ENTITY_TAG_LIST.test(header)) return false;
  const etag = `"${sha256}"`;
  return [...header.matchAll(new RegExp(ENTITY_TAG, 'gu'))]
    .some(([tag]) => (comparison === 'weak' ? tag.replace(/^W\//u, '') : tag) === etag);
}

/**
 * One immutable search resource, named by its version and URL token. A
 * token's bytes never change, so the response is immutable; a token that no
 * longer names published resources answers `410`.
 */
export async function getCatalogSearchResourceResponse(
  locate: CatalogSearchResourceLocator,
  versionInput: unknown,
  resourceInput: unknown,
  request?: Request,
): Promise<Response> {
  const version = normalizeRegisteredVersionKey(versionInput);
  const target = typeof resourceInput === 'string'
    ? parseSearchResource(resourceInput)
    : null;
  if (!version || !target) return unavailable(404);

  const assets = await locate(version, target.token);
  if (assets === 404 || assets === 410) return unavailable(assets);

  const ifMatch = request?.headers.get('If-Match') ?? null;
  const ifNoneMatch = request?.headers.get('If-None-Match') ?? null;
  // The deployment-local manifest binds each artifact's exact bytes. A matching
  // validator needs this verified identity, without downloading the artifact.
  const loadedManifest = target.kind === 'manifest' || ifMatch !== null || ifNoneMatch !== null
    ? await assets.loadManifest(version, request)
    : undefined;
  if (loadedManifest) {
    const sha256 = target.kind === 'manifest'
      ? loadedManifest.resource.sha256
      : loadedManifest.manifest.data.scopes[target.scope].artifacts[target.artifact].sha256;
    if (ifMatch !== null && !matchesResourceEtag(ifMatch, sha256, 'strong')) {
      return new Response(null, { status: 412, headers: NO_STORE_HEADERS });
    }
    if (ifNoneMatch !== null && matchesResourceEtag(ifNoneMatch, sha256, 'weak')) {
      return new Response(null, { status: 304, headers: resourceHeaders(sha256) });
    }
  }

  const resource = target.kind === 'manifest'
    ? loadedManifest!.resource
    : await assets.loadArtifact(
      version,
      target.scope,
      target.artifact,
      request,
      loadedManifest?.manifest,
    );
  return new Response(request?.method === 'HEAD' ? null : resource.bytes, {
    headers: resourceHeaders(resource.sha256),
  });
}
