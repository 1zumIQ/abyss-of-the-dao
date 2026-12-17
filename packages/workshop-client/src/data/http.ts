'use client';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { observeRequestLifetime, type RequestLifetimeFacts } from '@daoyuan/monitoring/request-lifetime';
import { z } from 'zod';
import { readRayIdHeader } from '@daoyuan/monitoring/failure-reference';
import { readWorkshopFailureId } from '@daoyuan/workshop-observability/support';

export const workshopDataErrorEnvelopeSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    code: z.string(),
    message: z.string().min(1),
  }),
});

export type WorkshopDataErrorKind = 'decode' | 'http' | 'network';

export type WorkshopDataFailureKind =
  | 'authentication'
  | 'contract'
  | 'forbidden'
  | 'network'
  | 'not_found'
  | 'rate_limited'
  | 'unavailable'
  | 'unexpected';

/**
 * Correlates a failed read with its request path, without the query. A
 * rejected fetch adds its lifetime facts; a received response adds the
 * Cloudflare Ray ID that locates its Worker invocation.
 */
type WorkshopDataRequestCorrelation = Partial<RequestLifetimeFacts> & Readonly<{
  endpoint: string;
  requestId?: string;
}>;

export class WorkshopDataError extends Error {
  /** The failed request; reported with the error's own properties. */
  readonly request?: WorkshopDataRequestCorrelation;

  constructor(
    readonly kind: WorkshopDataErrorKind,
    message: string,
    readonly status: number | null = null,
    readonly code: string | null = null,
    readonly retryAfterMilliseconds: number | null = null,
    readonly failureId: string | null = null,
    options?: ErrorOptions & Readonly<{ request?: WorkshopDataRequestCorrelation }>,
  ) {
    super(message, options);
    this.name = 'WorkshopDataError';
    if (options?.request !== undefined) this.request = options.request;
  }
}

export function parseRetryAfterMilliseconds(
  value: string | null,
  now = Date.now(),
): number | null {
  if (value === null) return null;
  const normalized = value.trim();
  if (/^\d+$/u.test(normalized)) {
    return Number(normalized) * 1_000;
  }
  const date = Date.parse(normalized);
  if (!Number.isFinite(date)) return null;
  return Math.max(0, date - now);
}

export function isRetryableWorkshopDataError(error: unknown): boolean {
  return error instanceof WorkshopDataError
    && (error.kind === 'network' || error.status === 503);
}

function endpointOf(pathname: string): string {
  return pathname.split('?', 1)[0]!;
}

/** The request facts of a received response. */
function responseCorrelation(pathname: string, response: Response): WorkshopDataRequestCorrelation {
  const requestId = readRayIdHeader(response.headers);
  return { endpoint: endpointOf(pathname), ...(requestId === null ? {} : { requestId }) };
}

function readUnknownJson(pathname: string, response: Response): Effect.Effect<unknown, WorkshopDataError> {
  return portStep(() => response.text()).pipe(
    Effect.mapError((cause) => new WorkshopDataError(
      'network',
      "Workshop data transfer was interrupted. Try again later.",
      response.status,
      null,
      null,
      readWorkshopFailureId(response.headers),
      { cause, request: responseCorrelation(pathname, response) },
    )),
    Effect.flatMap((source) => Effect.try({
      try: () => JSON.parse(source) as unknown,
      catch: (cause) => new WorkshopDataError(
        'decode',
        "The server returned unrecognized Workshop data",
        response.status,
        null,
        null,
        readWorkshopFailureId(response.headers),
        { cause, request: responseCorrelation(pathname, response) },
      ),
    })),
  );
}

export function requestWorkshopData<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
  options?: Pick<RequestInit, 'cache' | 'credentials'>,
): Promise<Value> {
  return runPromise(Effect.gen(function* () {
    const observed = yield* portStep(() => observeRequestLifetime(() => fetch(pathname, {
      cache: options?.cache ?? 'no-store',
      credentials: options?.credentials ?? 'same-origin',
      headers: { Accept: 'application/json' },
    })));
    if (observed.status === 'rejected') {
      const request = { endpoint: endpointOf(pathname), ...observed.lifetime };
      return yield* Effect.fail(new WorkshopDataError(
        'network',
        "The network connection was interrupted. Try again later.",
        undefined,
        undefined,
        undefined,
        undefined,
        { cause: observed.reason, request },
      ));
    }
    const response = observed.value;

    if (!response.ok) {
      // Status and Retry-After remain authoritative for non-JSON error bodies;
      // retain the body-read failure as the diagnostic cause.
      const parsed = yield* portStep(() => response.json() as Promise<unknown>).pipe(Effect.match({
        onSuccess: (raw) => workshopDataErrorEnvelopeSchema.safeParse(raw),
        onFailure: (error) => ({ success: false as const, error }),
      }));
      return yield* Effect.fail(new WorkshopDataError(
        'http',
        parsed.success ? parsed.data.data.message : "The Workshop service is temporarily unavailable",
        response.status,
        parsed.success ? parsed.data.data.code : null,
        parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
        readWorkshopFailureId(response.headers),
        {
          ...(parsed.success ? {} : { cause: parsed.error }),
          request: responseCorrelation(pathname, response),
        },
      ));
    }

    const raw = yield* readUnknownJson(pathname, response);
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      return yield* Effect.fail(new WorkshopDataError(
        'decode',
        "The server returned incompatible Workshop data",
        response.status,
        null,
        null,
        readWorkshopFailureId(response.headers),
        { cause: parsed.error, request: responseCorrelation(pathname, response) },
      ));
    }
    return parsed.data;
  }).pipe(Effect.tapError((error) => Effect.sync(() => {
    if (error instanceof WorkshopDataError && (error.kind !== 'http' || (error.status ?? 0) >= 500)) {
      reportWorkshopClientFailure(error, { subsystem: 'observability', operation: 'request_data',
        endpoint: endpointOf(pathname),
        ...(error.failureId === null ? {} : { failureId: error.failureId }),
        ...(error.request?.requestId === undefined ? {} : { requestId: error.request.requestId }) }, { logToConsole: false });
    }
  }))));
}

export function workshopDataFailureKind(
  error: unknown,
): WorkshopDataFailureKind {
  if (!(error instanceof WorkshopDataError)) return 'unexpected';
  if (error.kind === 'network') return 'network';
  if (error.kind === 'decode') return 'contract';
  if (error.status === 401) return 'authentication';
  if (error.status === 403) return 'forbidden';
  if (error.status === 404) return 'not_found';
  if (error.status === 429) return 'rate_limited';
  return 'unavailable';
}

function workshopDataAccessKind(
  error: unknown,
): 'authentication' | 'forbidden' | 'not_found' | null {
  const kind = workshopDataFailureKind(error);
  return kind === 'authentication' || kind === 'forbidden' || kind === 'not_found'
    ? kind
    : null;
}

/**
 * Access failures always withdraw a cached private projection, even when SWR
 * still exposes the last successful value beside the revalidation error.
 */
export function shouldWithdrawWorkshopData(error: unknown): boolean {
  return workshopDataAccessKind(error) !== null;
}
