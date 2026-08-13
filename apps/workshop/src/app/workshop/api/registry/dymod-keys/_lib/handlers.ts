import 'server-only';

import {
  assertDymodPublicKeyRegistryCoversPublishedKeys,
  type PublishedSigningKeyIdReader,
} from '@/modules/dymod/server/published-key-preflight';
import {
  readDymodPublicKeyRegistryDocument,
  type DymodPublicKeyRegistryDocument,
} from '@/modules/dymod/server/public-key-registry';
import { assertWorkshopBrowserJsonByteLength } from '@/platform/browser-json';
import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

const PUBLIC_CORS_HEADERS = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'If-None-Match',
  'Access-Control-Expose-Headers': 'ETag',
  'Cross-Origin-Resource-Policy': 'cross-origin',
} satisfies Readonly<Record<string, string>>);

const PUBLIC_REGISTRY_CACHE_HEADERS = Object.freeze({
  'Cache-Control': 'public, max-age=0, must-revalidate',
  // Every request must re-run the published-key subset preflight. A CDN hit
  // would bypass that gate during a signing-key rotation.
  ...createWorkshopProviderCacheHeaders('no-store'),
} satisfies Readonly<Record<string, string>>);

const PUBLIC_REGISTRY_NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  ...createWorkshopProviderCacheHeaders('no-store'),
} satisfies Readonly<Record<string, string>>);

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopDymodKeyRegistryHttpHandlerDependencies = Readonly<{
  environment: WorkshopEnvironment;
  publishedSigningKeyIdReader: PublishedSigningKeyIdReader;
  readRegistry?: (
    environment: WorkshopEnvironment,
  ) => DymodPublicKeyRegistryDocument;
}>;

function hasNoQueryParameters(request: Request): boolean {
  return new URL(request.url).searchParams.size === 0;
}

function isOptionalWhitespace(character: string | undefined): boolean {
  return character === ' ' || character === '\t';
}

function isEntityTagCharacter(character: string): boolean {
  const code = character.charCodeAt(0);
  return code === 0x21 || (code >= 0x23 && code <= 0x7e) || code >= 0x80;
}

/** RFC 9110 If-None-Match uses weak comparison for GET and HEAD. */
function matchesIfNoneMatch(value: string | null, currentEtag: string): boolean {
  if (value === null) return false;

  let cursor = 0;
  const skipWhitespace = () => {
    while (isOptionalWhitespace(value[cursor])) cursor += 1;
  };

  skipWhitespace();
  if (value[cursor] === '*') {
    cursor += 1;
    skipWhitespace();
    return cursor === value.length;
  }

  let matched = false;
  let parsedAny = false;
  while (cursor < value.length) {
    if (value.startsWith('W/', cursor)) cursor += 2;
    if (value[cursor] !== '"') return false;

    const tagStart = cursor;
    cursor += 1;
    while (cursor < value.length && value[cursor] !== '"') {
      const character = value[cursor];
      if (character === undefined || !isEntityTagCharacter(character)) return false;
      cursor += 1;
    }
    if (value[cursor] !== '"') return false;
    cursor += 1;

    parsedAny = true;
    matched ||= value.slice(tagStart, cursor) === currentEtag;
    skipWhitespace();
    if (cursor === value.length) return parsedAny && matched;
    if (value[cursor] !== ',') return false;
    cursor += 1;
    skipWhitespace();
    if (cursor === value.length) return false;
  }

  return parsedAny && matched;
}

function emptyResponse(status: 400 | 404 | 503): Response {
  return new Response(null, {
    status,
    headers: {
      ...PUBLIC_CORS_HEADERS,
      ...PUBLIC_REGISTRY_NO_STORE_HEADERS,
      'X-Content-Type-Options': 'nosniff',
      ...(status === 503 ? { 'Retry-After': '60' } : {}),
    },
  });
}

export function createWorkshopDymodKeyRegistryHttpHandlers(
  dependencies: WorkshopDymodKeyRegistryHttpHandlerDependencies,
) {
  const readRegistry = dependencies.readRegistry
    ?? readDymodPublicKeyRegistryDocument;

  function disabled(): Response | null {
    return dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true'
      ? null
      : emptyResponse(404);
  }

  async function get(request: Request): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    if (!hasNoQueryParameters(request)) return emptyResponse(400);

    let registry: DymodPublicKeyRegistryDocument;
    try {
      registry = readRegistry(dependencies.environment);
      const publishedSigningKeyIds = await dependencies
        .publishedSigningKeyIdReader(registry.envelope.data.trustDomain);
      assertDymodPublicKeyRegistryCoversPublishedKeys(
        registry.envelope,
        publishedSigningKeyIds,
      );
      // The key registry is a cryptographic JCS document. Keep its one
      // canonical serialization and apply the shared ceiling to those exact
      // bytes instead of re-encoding it with ordinary JSON.stringify.
      const canonicalByteLength = Buffer.byteLength(registry.canonicalJson, 'utf8');
      if (canonicalByteLength !== registry.bytes.byteLength) throw new Error();
      assertWorkshopBrowserJsonByteLength(canonicalByteLength);
    } catch (error) {
      const response = emptyResponse(503);
      reportWorkshopFailure(error, {
        boundary: 'http',
        subsystem: 'registry',
        operation: 'read_dymod_key_registry',
        httpStatus: response.status,
        method: 'GET',
      }, request);
      return response;
    }

    const headers = {
      ...PUBLIC_CORS_HEADERS,
      ...PUBLIC_REGISTRY_CACHE_HEADERS,
      ETag: registry.etag,
      'X-Content-Type-Options': 'nosniff',
    };
    if (matchesIfNoneMatch(request.headers.get('if-none-match'), registry.etag)) {
      return new Response(null, { status: 304, headers });
    }

    return new Response(registry.canonicalJson, {
      headers: {
        ...headers,
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': String(registry.bytes.byteLength),
      },
    });
  }

  function options(request: Request): Response {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    if (!hasNoQueryParameters(request)) return emptyResponse(400);

    return new Response(null, {
      status: 204,
      headers: {
        ...PUBLIC_CORS_HEADERS,
        'Access-Control-Max-Age': '86400',
        'Cache-Control': 'public, max-age=86400',
        ...createWorkshopProviderCacheHeaders('public, max-age=86400'),
      },
    });
  }

  return Object.freeze({ get, options });
}
