import 'server-only';

import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Result from 'effect/Result';
import { z } from 'zod';

import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import type { WorkshopIdentityErrorCode } from '@daoyuan/workshop-governance/identity/domain';
import { WORKSHOP_API_RESPONSE_SECURITY_HEADERS } from '@daoyuan/workshop-client/server/browser-json';
export { WORKSHOP_API_RESPONSE_SECURITY_HEADERS } from '@daoyuan/workshop-client/server/browser-json';

import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';

export const WORKSHOP_API_NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'private, no-store',
  ...createWorkshopProviderCacheHeaders('no-store'),
  ...WORKSHOP_API_RESPONSE_SECURITY_HEADERS,
} satisfies Readonly<Record<string, string>>);

/** Administration responses are also unreadable from other origins. */
export const WORKSHOP_ADMIN_API_NO_STORE_HEADERS = Object.freeze({
  ...WORKSHOP_API_NO_STORE_HEADERS,
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);

export const WORKSHOP_API_JSON_MAX_BYTES = 64 * 1024;

export type WorkshopJsonParseOptions = Readonly<{
  maxBytes?: number;
}>;

const workshopApiJsonErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
]);

type WorkshopApiJsonErrorCode = z.infer<
  typeof workshopApiJsonErrorCodeSchema
>;

export const workshopApiTransportErrorCodeSchema = z.union([
  workshopApiJsonErrorCodeSchema,
  z.enum([
    'AUTHENTICATION_REQUIRED',
    'FORBIDDEN',
    'NOT_FOUND',
    'SERVICE_UNAVAILABLE',
  ]),
]);

export type WorkshopApiTransportErrorCode = z.infer<
  typeof workshopApiTransportErrorCodeSchema
>;

export type WorkshopApiErrorMapping = Readonly<{
  message: string;
  status: number;
}>;

export type WorkshopApiTransportErrors = Readonly<Record<
  WorkshopApiTransportErrorCode,
  WorkshopApiErrorMapping
>>;

export const WORKSHOP_API_TRANSPORT_ERROR_STATUSES = Object.freeze({
  INVALID_REQUEST: 400,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  AUTHENTICATION_REQUIRED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  SERVICE_UNAVAILABLE: 503,
} as const satisfies Record<WorkshopApiTransportErrorCode, number>);

/**
 * Builds an area's transport error table in the shared wording for `subject`;
 * `messages` keeps the wording an area shipped differently.
 */
export function workshopApiTransportErrors(
  subject: string,
  messages: Readonly<Partial<Record<WorkshopApiTransportErrorCode, string>>> = {},
): WorkshopApiTransportErrors {
  const defaults: Readonly<Record<WorkshopApiTransportErrorCode, string>> = {
    INVALID_REQUEST: `The Workshop ${subject} request is invalid`,
    PAYLOAD_TOO_LARGE: `The Workshop ${subject} request is too large`,
    UNSUPPORTED_MEDIA_TYPE: `The Workshop ${subject} request media type is not supported`,
    AUTHENTICATION_REQUIRED: 'A verified Discord session is required',
    FORBIDDEN: `The Workshop ${subject} operation is not permitted`,
    NOT_FOUND: `The requested Workshop ${subject} endpoint does not exist`,
    SERVICE_UNAVAILABLE: `The Workshop ${subject} service is temporarily unavailable`,
  };
  const mapping = (code: WorkshopApiTransportErrorCode) => Object.freeze({
    message: messages[code] ?? defaults[code],
    status: WORKSHOP_API_TRANSPORT_ERROR_STATUSES[code],
  });
  return Object.freeze({
    INVALID_REQUEST: mapping('INVALID_REQUEST'),
    PAYLOAD_TOO_LARGE: mapping('PAYLOAD_TOO_LARGE'),
    UNSUPPORTED_MEDIA_TYPE: mapping('UNSUPPORTED_MEDIA_TYPE'),
    AUTHENTICATION_REQUIRED: mapping('AUTHENTICATION_REQUIRED'),
    FORBIDDEN: mapping('FORBIDDEN'),
    NOT_FOUND: mapping('NOT_FOUND'),
    SERVICE_UNAVAILABLE: mapping('SERVICE_UNAVAILABLE'),
  });
}

/** Resolves area codes before transport codes; anything else is unavailable. */
export function workshopApiErrorMapping(
  code: string,
  areaErrors: Readonly<Partial<Record<string, WorkshopApiErrorMapping>>>,
  transportErrors: WorkshopApiTransportErrors,
): WorkshopApiErrorMapping {
  return areaErrors[code]
    ?? transportErrors[code as WorkshopApiTransportErrorCode]
    ?? transportErrors.SERVICE_UNAVAILABLE;
}

/**
 * Maps a session failure to its transport code. Administration APIs hide
 * banned profiles instead, through workshopAdministrationAccessHttpErrorCode.
 */
export function workshopApiIdentityErrorCode(
  code: WorkshopIdentityErrorCode,
): 'AUTHENTICATION_REQUIRED' | 'FORBIDDEN' | null {
  if (code === 'AUTHENTICATION_REQUIRED') return 'AUTHENTICATION_REQUIRED';
  if (code === 'PROFILE_BANNED' || code === 'FORBIDDEN') return 'FORBIDDEN';
  return null;
}

export type ParsedWorkshopJson<Value> =
  | Readonly<{ ok: true; value: Value }>
  | Readonly<{
    ok: false;
    code: WorkshopApiJsonErrorCode;
    status: 400 | 413 | 415;
  }>;

function hasSupportedJsonContentType(value: string | null): boolean {
  if (!value) return false;
  const parts = value.split(';');
  if (parts.shift()?.trim().toLowerCase() !== 'application/json') return false;
  for (const parameter of parts) {
    const separator = parameter.indexOf('=');
    if (separator <= 0) return false;
    const name = parameter.slice(0, separator).trim().toLowerCase();
    const rawValue = parameter.slice(separator + 1).trim();
    const normalizedValue = rawValue.startsWith('"') && rawValue.endsWith('"')
      ? rawValue.slice(1, -1)
      : rawValue;
    if (name !== 'charset' || normalizedValue.toLowerCase() !== 'utf-8') return false;
  }
  return true;
}

function contentLengthExceedsLimit(value: string | null, maxBytes: number): boolean {
  if (!value || !/^\d+$/u.test(value.trim())) return false;
  try {
    return BigInt(value.trim()) > BigInt(maxBytes);
  } catch {
    return false;
  }
}

/** Stops reading a body that is not wanted; a failed cancel changes nothing for the caller. */
function cancelReading(reader: ReadableStreamDefaultReader<Uint8Array>): Effect.Effect<void> {
  return portStep(() => reader.cancel()).pipe(
    // The body is already refused or its read failed; a cancel that also fails has nothing to add.
    Effect.ignore,
  );
}

function readBoundedUtf8Body(
  request: Request,
  maxBytes: number,
): Effect.Effect<string | null | 'too-large', unknown> {
  const { body } = request;
  if (!body) return Effect.succeed(null);
  return Effect.acquireUseRelease(
    Effect.sync(() => body.getReader()),
    (reader) => Effect.gen(function* () {
      const decoder = new TextDecoder('utf-8', { fatal: true });
      const textSegments: string[] = [];
      let pendingText: string[] = [];
      let pendingCodeUnits = 0;
      let byteLength = 0;
      const appendText = (value: string) => {
        if (value.length === 0) return;
        pendingText.push(value);
        pendingCodeUnits += value.length;
        if (pendingCodeUnits < 64 * 1024) return;
        textSegments.push(pendingText.join(''));
        pendingText = [];
        pendingCodeUnits = 0;
      };
      for (;;) {
        const { done, value } = yield* portStep(() => reader.read());
        if (done) break;

        if (value.byteLength > maxBytes - byteLength) {
          yield* cancelReading(reader);
          return 'too-large' as const;
        }
        byteLength += value.byteLength;
        yield* Effect.try({ try: () => appendText(decoder.decode(value, { stream: true })), catch: (cause) => cause });
      }
      yield* Effect.try({ try: () => appendText(decoder.decode()), catch: (cause) => cause });
      if (byteLength === 0) return null;
      if (pendingText.length > 0) textSegments.push(pendingText.join(''));
      return textSegments.join('');
    }),
    (reader, exit) => Effect.gen(function* () {
      // A failed or interrupted read cancels the body before the lock is released, as the stream's owner stops reading.
      if (!Exit.isSuccess(exit)) yield* cancelReading(reader);
      reader.releaseLock();
    }),
  );
}

export function parseWorkshopJson<Value>(
  request: Request,
  schema: z.ZodType<Value>,
  options: WorkshopJsonParseOptions = {},
): Effect.Effect<ParsedWorkshopJson<Value>> {
  return Effect.gen(function* (): Effect.fn.Return<ParsedWorkshopJson<Value>> {
    const maxBytes = options.maxBytes ?? WORKSHOP_API_JSON_MAX_BYTES;
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
      return yield* Effect.die(new TypeError('Workshop JSON byte limit must be a positive safe integer'));
    }
    const contentEncoding = request.headers.get('content-encoding');
    if (contentEncoding !== null && contentEncoding.trim().toLowerCase() !== 'identity') {
      return { ok: false, code: 'UNSUPPORTED_MEDIA_TYPE', status: 415 };
    }
    if (!hasSupportedJsonContentType(request.headers.get('content-type'))) {
      return { ok: false, code: 'UNSUPPORTED_MEDIA_TYPE', status: 415 };
    }
    if (contentLengthExceedsLimit(request.headers.get('content-length'), maxBytes)) {
      return { ok: false, code: 'PAYLOAD_TOO_LARGE', status: 413 };
    }

    const body = yield* Effect.result(readBoundedUtf8Body(request, maxBytes).pipe(Effect.catchDefect(Effect.fail)));
    if (Result.isFailure(body)) return { ok: false, code: 'INVALID_REQUEST', status: 400 };
    if (body.success === 'too-large') {
      return { ok: false, code: 'PAYLOAD_TOO_LARGE', status: 413 };
    }
    if (!body.success) return { ok: false, code: 'INVALID_REQUEST', status: 400 };
    return parseJsonBody(body.success, schema);
  }).pipe(Effect.withSpan('workshop.http.parse-json'));
}

function parseJsonBody<Value>(body: string, schema: z.ZodType<Value>): ParsedWorkshopJson<Value> {
  try {
    const parsed = schema.safeParse(
      JSON.parse(body),
    );
    if (!parsed.success) {
      return { ok: false, code: 'INVALID_REQUEST', status: 400 };
    }
    return { ok: true, value: parsed.data };
  } catch {
    return { ok: false, code: 'INVALID_REQUEST', status: 400 };
  }
}

/** Parses dynamic route parameters; an invalid or unavailable value is null. */
export function readWorkshopRouteParameters<Parameters>(
  params: Promise<unknown>,
  schema: z.ZodType<Parameters>,
): Effect.Effect<Parameters | null> {
  return awaitPort(params).pipe(
    Effect.map((value) => {
      const parsed = schema.safeParse(value);
      return parsed.success ? parsed.data : null;
    }),
    Effect.catchDefect(Effect.fail),
    // An unavailable or unreadable parameter set answers like an invalid one: the route is not found.
    Effect.orElseSucceed(() => null),
  );
}

export function hasNoQueryParameters(request: Request): boolean {
  return new URL(request.url).searchParams.size === 0;
}

export function hasNoRequestBody(request: Request): boolean {
  if (request.body !== null || request.headers.has('transfer-encoding')) return false;
  const contentLength = request.headers.get('content-length');
  return contentLength === null || /^\s*0\s*$/u.test(contentLength);
}
