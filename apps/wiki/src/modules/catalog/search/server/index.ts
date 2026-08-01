import 'server-only';

import { normalizeRegisteredVersionKey } from '@daoyuan/catalog/versioning';
import {
  loadCatalogSearchArtifact,
  loadCatalogSearchManifest,
} from '#wiki/provider/catalog-search';
import { catalogSearchRevisions } from '@daoyuan/catalog-data/search-metadata';
import type {
  CatalogSearchResource,
  CatalogSearchScope,
} from '@daoyuan/catalog/search';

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

type SearchResourceTarget =
  | Readonly<{ revision: string; kind: 'manifest' }>
  | Readonly<{
      revision: string;
      kind: 'artifact';
      scope: CatalogSearchScope;
      artifact: 'orama' | 'legacy';
    }>;

function parseSearchResource(resource: string): SearchResourceTarget | null {
  const manifest = MANIFEST_RESOURCE.exec(resource);
  if (manifest?.[1]) {
    return { revision: `sha256:${manifest[1]}`, kind: 'manifest' };
  }
  const artifact = ARTIFACT_RESOURCE.exec(resource);
  if (artifact?.[1] && artifact[2] && artifact[3]) {
    return {
      revision: `sha256:${artifact[3]}`,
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

function resourceResponse(resource: CatalogSearchResource): Response {
  return new Response(resource.bytes, {
    headers: {
      'Cache-Control': IMMUTABLE_CACHE_CONTROL,
      'CDN-Cache-Control': IMMUTABLE_CACHE_CONTROL,
      'Content-Type': 'application/json; charset=utf-8',
      ETag: `"${resource.sha256}"`,
    },
  });
}

export async function getCatalogSearchResourceResponse(
  versionInput: unknown,
  resourceInput: unknown,
  request?: Request,
): Promise<Response> {
  const version = normalizeRegisteredVersionKey(versionInput);
  const target = typeof resourceInput === 'string'
    ? parseSearchResource(resourceInput)
    : null;
  if (!version || !target) return unavailable(404);

  if (target.revision !== catalogSearchRevisions[version]) {
    return unavailable(410);
  }

  const resource = target.kind === 'manifest'
    ? (await loadCatalogSearchManifest(version, request)).resource
    : await loadCatalogSearchArtifact(
      version,
      target.scope,
      target.artifact,
      request,
    );
  return resourceResponse(resource);
}
