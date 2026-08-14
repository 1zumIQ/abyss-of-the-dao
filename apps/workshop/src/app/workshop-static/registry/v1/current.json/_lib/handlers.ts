import 'server-only';

import { createHash } from 'node:crypto';

import {
  readWorkshopBlobWithinLimit,
  type WorkshopRegistryCurrentPointerStorePort,
} from '@/platform/blob';
import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

export const WORKSHOP_REGISTRY_CURRENT_MAXIMUM_BYTES = 64 * 1_024;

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

function isOptionalWhitespace(character: string | undefined): boolean {
  return character === ' ' || character === '\t';
}

function isEntityTagCharacter(character: string): boolean {
  const code = character.charCodeAt(0);
  return code === 0x21 || (code >= 0x23 && code <= 0x7e) || code >= 0x80;
}

/** RFC 9110 requires weak comparison for If-None-Match on GET and HEAD. */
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
  async function respond(request: Request, includeBody: boolean): Promise<Response> {
    if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return emptyResponse(404);
    }

    try {
      const pointerStore = dependencies.getPointerStore();
      // The pointer is private, so `readFresh` performs an origin-consistent
      // provider read instead of consulting the public Blob cache path.
      const pointer = await pointerStore.readFresh({
        signal: request.signal,
        bodyTimeoutMs: WORKSHOP_REGISTRY_CURRENT_BODY_TIMEOUT_MS,
      });
      if (pointer === null) return emptyResponse(404);

      const bytes = await readWorkshopBlobWithinLimit(
        pointer,
        WORKSHOP_REGISTRY_CURRENT_MAXIMUM_BYTES,
      );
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
    } catch (error) {
      const response = emptyResponse(503);
      reportWorkshopFailure(error, {
        boundary: 'http',
        subsystem: 'registry',
        operation: 'read_registry_current_pointer',
        httpStatus: response.status,
        method: includeBody ? 'GET' : 'HEAD',
      }, request);
      return response;
    }
  }

  return Object.freeze({
    get: (request: Request) => respond(request, true),
    head: (request: Request) => respond(request, false),
  });
}
