import 'server-only';

import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Result from 'effect/Result';
import * as z from 'zod';

import { contentLengthExceedsLimit, hasIdentityContentEncoding } from '@daoyuan/http/request-body';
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

/** Author content served as a document runs no script and is unreadable from other origins. */
export const WORKSHOP_UNTRUSTED_SOURCE_HEADERS = Object.freeze({
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);

/** Private author content no cache may keep. */
export const WORKSHOP_PRIVATE_SOURCE_HEADERS = Object.freeze({
  ...WORKSHOP_API_NO_STORE_HEADERS,
  ...WORKSHOP_UNTRUSTED_SOURCE_HEADERS,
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

const WORKSHOP_API_TRANSPORT_ERROR_STATUSES = Object.freeze({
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
    /** The area's error table owns its status. */
    code: WorkshopApiJsonErrorCode;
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

/** Stops reading a body that is not wanted; a failed cancel changes nothing for the caller. */
function cancelReading(reader: ReadableStreamDefaultReader<Uint8Array>): Effect.Effect<void> {
  return portStep(() => reader.cancel()).pipe(
    // The body is already refused or its read failed; a cancel that also fails has nothing to add.
    Effect.ignore,
  );
}

/**
 * The request body as text: `null` when it is empty, `too-large` past
 * `maxBytes` and `malformed` when it is not UTF-8, which are the client's
 * input. A body the runtime fails to read is the step's failure.
 */
function readBoundedUtf8Body(
  request: Request,
  maxBytes: number,
): Effect.Effect<string | null | 'too-large' | 'malformed', unknown> {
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
      // The fatal decoder throws on bytes that are not UTF-8, which the client sent.
      const decoded = (decode: () => string) => Effect.result(Effect.try({
        try: () => appendText(decode()),
        catch: (cause) => cause,
      }));
      for (;;) {
        const { done, value } = yield* portStep(() => reader.read());
        if (done) break;

        if (value.byteLength > maxBytes - byteLength) {
          yield* cancelReading(reader);
          return 'too-large' as const;
        }
        byteLength += value.byteLength;
        if (Result.isFailure(yield* decoded(() => decoder.decode(value, { stream: true })))) {
          yield* cancelReading(reader);
          return 'malformed' as const;
        }
      }
      if (Result.isFailure(yield* decoded(() => decoder.decode()))) return 'malformed' as const;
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

/**
 * Reads and validates a JSON request body. What the client sent wrong (media
 * type, encoding, size, UTF-8, JSON or schema) is the answer it gets; a body
 * the runtime fails to read and a defect of the parse are the step's failure,
 * which the route's projection answers and reports.
 */
export function parseWorkshopJson<Value>(
  request: Request,
  schema: z.ZodType<Value>,
  options: WorkshopJsonParseOptions = {},
): Effect.Effect<ParsedWorkshopJson<Value>, unknown> {
  return Effect.gen(function* (): Effect.fn.Return<ParsedWorkshopJson<Value>, unknown> {
    const maxBytes = options.maxBytes ?? WORKSHOP_API_JSON_MAX_BYTES;
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
      return yield* Effect.die(new TypeError('Workshop JSON byte limit must be a positive safe integer'));
    }
    if (!hasIdentityContentEncoding(request.headers.get('content-encoding'))
      || !hasSupportedJsonContentType(request.headers.get('content-type'))) {
      return { ok: false, code: 'UNSUPPORTED_MEDIA_TYPE' };
    }
    if (contentLengthExceedsLimit(request.headers.get('content-length'), maxBytes)) {
      return { ok: false, code: 'PAYLOAD_TOO_LARGE' };
    }

    const body = yield* readBoundedUtf8Body(request, maxBytes);
    if (body === 'too-large') return { ok: false, code: 'PAYLOAD_TOO_LARGE' };
    if (body === null || body === 'malformed') return { ok: false, code: 'INVALID_REQUEST' };
    // The client sent bytes that are not JSON; the answer is its INVALID_REQUEST.
    const json = yield* Effect.result(Effect.try({ try: (): unknown => JSON.parse(body), catch: (cause) => cause }));
    if (Result.isFailure(json)) return { ok: false, code: 'INVALID_REQUEST' };
    const parsed = schema.safeParse(json.success);
    return parsed.success ? { ok: true, value: parsed.data } : { ok: false, code: 'INVALID_REQUEST' };
  }).pipe(Effect.withSpan('workshop.http.parse-json'));
}

/**
 * Parses dynamic route parameters; an invalid value is null. A parameter set
 * the framework fails to provide is not invalid input: it stays the step's
 * failure, which the route's projection answers and reports.
 */
export function readWorkshopRouteParameters<Parameters>(
  params: Promise<unknown>,
  schema: z.ZodType<Parameters>,
): Effect.Effect<Parameters | null, unknown> {
  return awaitPort(params).pipe(Effect.map((value) => {
    const parsed = schema.safeParse(value);
    return parsed.success ? parsed.data : null;
  }));
}
