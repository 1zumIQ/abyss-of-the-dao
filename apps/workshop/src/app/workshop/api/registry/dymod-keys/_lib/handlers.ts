import 'server-only';

import * as Effect from 'effect/Effect';

import { withWorkshopDb } from '@/platform/database';
import { matchesIfNoneMatch } from '@daoyuan/cache/if-none-match';

import { assertDymodPublicKeyRegistryCoversPublishedKeys, type PublishedSigningKeyIdReader } from '@daoyuan/registry/server/published-key-preflight';
import { readDymodPublicKeyRegistryDocument, type DymodPublicKeyRegistryDocument } from '@/platform/dymod-keys/public-key-registry';
import { assertWorkshopBrowserJsonByteLength } from '@daoyuan/workshop-client/server/browser-json';
import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';
import {
  createDrizzlePublishedSigningKeyIdReader,
} from '@daoyuan/registry/server/drizzle-published-signing-key-id-reader';
import { runWorkshopRoute, workshopRouteStep } from '@/app/workshop/api/_lib/http-effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { hasNoQueryParameters } from '@daoyuan/http/request-body';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

const PUBLIC_CORS_HEADERS = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'If-None-Match',
  'Access-Control-Expose-Headers': 'ETag',
  'Cross-Origin-Resource-Policy': 'cross-origin',
} satisfies Readonly<Record<string, string>>);

const PUBLIC_REGISTRY_CACHE_HEADERS = Object.freeze({
  'Cache-Control': 'private, max-age=0, must-revalidate',
  // Every request must re-run the published-key subset preflight. A CDN hit
  // would bypass that gate during a signing-key rotation.
  ...createWorkshopProviderCacheHeaders('no-store'),
} satisfies Readonly<Record<string, string>>);

const PUBLIC_REGISTRY_NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  ...createWorkshopProviderCacheHeaders('no-store'),
} satisfies Readonly<Record<string, string>>);

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

type Dependencies = Readonly<{
  environment: WorkshopEnvironment;
  publishedSigningKeyIdReader: PublishedSigningKeyIdReader;
  readRegistry?: (
    environment: WorkshopEnvironment,
  ) => DymodPublicKeyRegistryDocument;
}>;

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
  dependencies: Dependencies,
) {
  const readRegistry = dependencies.readRegistry
    ?? readDymodPublicKeyRegistryDocument;

  function disabled(): Response | null {
    return isWorkshopZoneEnabled(dependencies.environment)
      ? null
      : emptyResponse(404);
  }

  /** The key registry, checked to cover every signing key a release was published with. */
  const readCoveredRegistry = Effect.fn('registry.read_dymod_key_registry')(function* () {
    return yield* workshopRouteStep((): Promise<DymodPublicKeyRegistryDocument> => runPromise(Effect.gen(function* () {
      const registry = readRegistry(dependencies.environment);
      const publishedSigningKeyIds = yield* portStep(() => dependencies
        .publishedSigningKeyIdReader(registry.envelope.data.trustDomain));
      assertDymodPublicKeyRegistryCoversPublishedKeys(
        registry.envelope,
        publishedSigningKeyIds,
      );
      // The key registry is a cryptographic JCS document. Keep its one
      // canonical serialization and apply the shared ceiling to those exact
      // bytes instead of re-encoding it with ordinary JSON.stringify.
      const canonicalByteLength = Buffer.byteLength(registry.canonicalJson, 'utf8');
      if (canonicalByteLength !== registry.bytes.byteLength) return yield* Effect.fail(new Error());
      assertWorkshopBrowserJsonByteLength(canonicalByteLength);
      return registry;
    })), () => emptyResponse(503));
  });

  function get(request: Request): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const unavailable = disabled();
      if (unavailable) return unavailable;
      if (!hasNoQueryParameters(request)) return emptyResponse(400);

      const registry = yield* portStep(() => runWorkshopRoute(readCoveredRegistry(), {
        request,
        subsystem: 'registry',
        operation: 'read_dymod_key_registry',
        project: () => emptyResponse(503),
      }));
      if (registry instanceof Response) return registry;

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
    }));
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

export const workshopDymodKeyRegistryHttpHandlers =
  createWorkshopDymodKeyRegistryHttpHandlers({
    environment: process.env,
    publishedSigningKeyIdReader: createDrizzlePublishedSigningKeyIdReader(
      withWorkshopDb,
      process.env,
    ),
  });
