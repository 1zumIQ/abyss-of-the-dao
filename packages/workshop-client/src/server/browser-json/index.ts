import 'server-only';

import type { z } from 'zod';
import { runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';

export const WORKSHOP_API_RESPONSE_SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
} satisfies Readonly<Record<string, string>>);

/**
 * Bounds non-streaming browser JSON responses. The budget was first sized one
 * megabyte under the retired Vercel 4.5 MiB response limit and remains the
 * Workshop browser contract.
 */
export const MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES = 3_500_000;

export class WorkshopBrowserJsonResponseTooLargeError extends Error {
  readonly code = 'WORKSHOP_BROWSER_JSON_RESPONSE_TOO_LARGE';

  constructor(
    readonly byteLength: number,
    readonly maxBytes: number = MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
    options?: ErrorOptions,
  ) {
    super('The Workshop browser JSON response exceeds its safe byte budget', options);
    this.name = 'WorkshopBrowserJsonResponseTooLargeError';
  }
}

export type EncodedWorkshopBrowserJson<Value> = Readonly<{
  value: Value;
  json: string;
  byteLength: number;
}>;

function requireResponseBudget(maxBytes: number): number {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new TypeError('Workshop browser JSON byte budget must be a positive safe integer');
  }
  return maxBytes;
}

export function assertWorkshopBrowserJsonByteLength(
  byteLength: number,
  rawMaxBytes: number = MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
): number {
  const maxBytes = requireResponseBudget(rawMaxBytes);
  if (!Number.isSafeInteger(byteLength) || byteLength < 0) {
    throw new TypeError('Workshop browser JSON byte length must be a nonnegative safe integer');
  }
  if (byteLength > maxBytes) {
    throw new WorkshopBrowserJsonResponseTooLargeError(byteLength, maxBytes);
  }
  return byteLength;
}

function encodeChecked<Value>(
  value: Value,
  rawMaxBytes: number,
): EncodedWorkshopBrowserJson<Value> {
  const maxBytes = requireResponseBudget(rawMaxBytes);
  const json = JSON.stringify(value);
  if (json === undefined) {
    throw new TypeError('Workshop browser JSON response must serialize to a JSON value');
  }
  const byteLength = assertWorkshopBrowserJsonByteLength(
    Buffer.byteLength(json, 'utf8'),
    maxBytes,
  );
  return Object.freeze({ value, json, byteLength });
}

/** Parse once, serialize once, and budget the exact bytes sent to the browser. */
export function encodeWorkshopBrowserJson<Value>(
  schema: z.ZodType<Value>,
  input: unknown,
  maxBytes: number = MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
): EncodedWorkshopBrowserJson<Value> {
  return runFailurePhaseSync('response_projection', () => (
    encodeChecked(schema.parse(input), maxBytes)
  ));
}

/** Serialize once and budget a value its owner already validated, without parsing it again. */
export function encodeValidatedWorkshopBrowserJson<Value>(
  value: Value,
  maxBytes: number = MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
): EncodedWorkshopBrowserJson<Value> {
  return runFailurePhaseSync('response_projection', () => encodeChecked(value, maxBytes));
}

/**
 * Applies the same budget to an already-decoded RSC projection. The generous
 * margin also leaves room for React Flight framing.
 */
export function assertWorkshopBrowserJsonSize<Value>(
  value: Value,
  maxBytes: number = MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
): Value {
  return encodeValidatedWorkshopBrowserJson(value, maxBytes).value;
}

/** Parse and budget an RSC projection before it can cross into component props. */
export function parseWorkshopBrowserJsonForRsc<Value>(
  schema: z.ZodType<Value>,
  input: unknown,
  maxBytes: number = MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
): Value {
  return encodeWorkshopBrowserJson(schema, input, maxBytes).value;
}

export function workshopBrowserJsonResponse<Value>(
  schema: z.ZodType<Value>,
  input: unknown,
  init: ResponseInit = {},
  maxBytes: number = MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
): Response {
  const encoded = encodeWorkshopBrowserJson(schema, input, maxBytes);
  return workshopEncodedBrowserJsonResponse(encoded, init);
}

/**
 * Serialize and budget a value its producer already validated, without
 * parsing it again. The browser decodes the response at its own boundary.
 */
export function workshopValidatedBrowserJsonResponse<Value>(
  value: Value,
  init: ResponseInit = {},
): Response {
  return workshopEncodedBrowserJsonResponse(
    runFailurePhaseSync('response_projection', () => (
      encodeChecked(value, MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES)
    )),
    init,
  );
}

/** Send a previously parsed and checked serialization without encoding again. */
export function workshopEncodedBrowserJsonResponse<Value>(
  encoded: EncodedWorkshopBrowserJson<Value>,
  init: ResponseInit = {},
): Response {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Content-Length', String(encoded.byteLength));
  return new Response(encoded.json, { ...init, headers });
}
