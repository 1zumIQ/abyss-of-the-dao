import 'server-only';

import { matchesIfNoneMatch } from '@daoyuan/cache/if-none-match';

import { createHash } from 'node:crypto';

import {
  readWorkshopBlobWithinLimit,
  type WorkshopRegistryCurrentPointerStorePort,
} from '@daoyuan/blob/workshop';
import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/authority';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

const WORKSHOP_REGISTRY_CURRENT_BODY_TIMEOUT_MS = 30_000;

const PUBLIC_POINTER_CACHE_HEADERS = Object.freeze({
  // Consumers use the strong ETag as the canonical-byte identity. Prevent an
  // intermediary from transforming the representation and weakening the tag.
  'Cache-Control': 'public, max-age=0, must-revalidate, no-transform',
  ...createWorkshopProviderCacheHeaders('public, s-maxage=60'),
} satisfies Readonly<Record<string, string>>);

const NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  ...createWorkshopProviderCacheHeaders('no-store'),
} satisfies Readonly<Record<string, string>>);

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopRegistryCurrentPointerHttpHandlerDependencies = Readonly<{
  environment: WorkshopEnvironment;
  /** Laziness is part of the disabled-zone contract: creating the port resolves Blob config. */
  getPointerStore: () => WorkshopRegistryCurrentPointerStorePort;
}>;

function emptyResponse(status: 404 | 503): Response {
  return new Response(null, {
    status,
    headers: {
      ...NO_STORE_HEADERS,
      'X-Content-Type-Options': 'nosniff',
      ...(status === 503 ? { 'Retry-After': '60' } : {}),
    },
  });
}

function strongEtag(bytes: Uint8Array): string {
  return `"${createHash('sha256').update(bytes).digest('hex')}"`;
}

export function createWorkshopRegistryCurrentPointerHttpHandlers(
  dependencies: WorkshopRegistryCurrentPointerHttpHandlerDependencies,
) {
  function respond(request: Request, includeBody: boolean): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      if (!isWorkshopZoneEnabled(dependencies.environment)) {
        return emptyResponse(404);
      }

      return yield* portStep(() => respondWorkshopRoute('registry', Effect.gen(function* () {
        const pointerStore = dependencies.getPointerStore();
        // The pointer is private, so `readFresh` performs an origin-consistent
        // provider read instead of consulting the public Blob cache path.
        const pointer = yield* portStep(() => pointerStore.readFresh({
          signal: request.signal,
          bodyTimeoutMs: WORKSHOP_REGISTRY_CURRENT_BODY_TIMEOUT_MS,
        }));
        if (pointer === null) return emptyResponse(404);

        const bytes = yield* portStep(() => readWorkshopBlobWithinLimit(
          pointer,
          REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
        ));
        const etag = strongEtag(bytes);
        const headers = {
          ...PUBLIC_POINTER_CACHE_HEADERS,
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': String(bytes.byteLength),
          ETag: etag,
          'X-Content-Type-Options': 'nosniff',
        };

        if (matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
          return new Response(null, { status: 304, headers });
        }

        // Copy into an ArrayBuffer-backed view accepted by the Web Response API;
        // the bytes themselves remain the exact verified Blob representation.
        const responseBytes = Uint8Array.from(bytes);
        return new Response(includeBody ? responseBytes : null, { headers });
      }), {
        request,
        subsystem: 'registry',
        operation: 'read_registry_current_pointer',
        project: () => emptyResponse(503),
      }));
    }));
  }

  return Object.freeze({
    get: (request: Request) => respond(request, true),
    head: (request: Request) => respond(request, false),
  });
}
