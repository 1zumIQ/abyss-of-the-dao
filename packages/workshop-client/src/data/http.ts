'use client';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { observeRequestLifetime, type RequestLifetimeFacts } from '@daoyuan/monitoring/request-lifetime';
import { z } from 'zod';
import { readWorkshopFailureId } from '@daoyuan/workshop-observability/support';

const errorEnvelopeSchema = z.object({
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

/** Correlates a rejected fetch with its request path, without the query. */
type WorkshopDataRequestCorrelation = RequestLifetimeFacts & Readonly<{ endpoint: string }>;

export class WorkshopDataError extends Error {
  /** Present only for a rejected fetch; reported with the error's own properties. */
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

async function readUnknownJson(response: Response): Promise<unknown> {
  let source: string;
  try {
    source = await response.text();
  } catch (cause) {
    throw new WorkshopDataError(
      'network',
      "Workshop data transfer was interrupted. Try again later.",
      response.status,
      null,
      null,
      readWorkshopFailureId(response.headers),
      { cause },
    );
  }
  try {
    return JSON.parse(source) as unknown;
  } catch (cause) {
    throw new WorkshopDataError(
      'decode',
      "The server returned unrecognized Workshop data",
      response.status,
      null,
      null,
      readWorkshopFailureId(response.headers),
      { cause },
    );
  }
}

export async function requestWorkshopData<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
  options?: Pick<RequestInit, 'cache' | 'credentials'>,
): Promise<Value> {
  try {
    const observed = await observeRequestLifetime(() => fetch(pathname, {
      cache: options?.cache ?? 'no-store',
      credentials: options?.credentials ?? 'same-origin',
      headers: { Accept: 'application/json' },
    }));
    if (observed.status === 'rejected') {
      const request = { endpoint: pathname.split('?', 1)[0]!, ...observed.lifetime };
      throw new WorkshopDataError(
        'network',
        "The network connection was interrupted. Try again later.",
        undefined,
        undefined,
        undefined,
        undefined,
        { cause: observed.reason, request },
      );
    }
    const response = observed.value;

    if (!response.ok) {
      // Status and Retry-After remain authoritative for non-JSON error bodies;
      // retain the body-read failure as the diagnostic cause.
      const parsed = await response.json().then(
        (raw: unknown) => errorEnvelopeSchema.safeParse(raw),
        (error: unknown) => ({ success: false as const, error }),
      );
      throw new WorkshopDataError(
        'http',
        parsed.success ? parsed.data.data.message : "The Workshop service is temporarily unavailable",
        response.status,
        parsed.success ? parsed.data.data.code : null,
        parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
        readWorkshopFailureId(response.headers),
        parsed.success ? undefined : { cause: parsed.error },
      );
    }

    const raw = await readUnknownJson(response);
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      throw new WorkshopDataError(
        'decode',
        "The server returned incompatible Workshop data",
        response.status,
        null,
        null,
        readWorkshopFailureId(response.headers),
        { cause: parsed.error },
      );
    }
    return parsed.data;
  } catch (error) {
    if (error instanceof WorkshopDataError && (error.kind !== 'http' || (error.status ?? 0) >= 500)) {
      reportWorkshopClientFailure(error, { subsystem: 'observability', operation: 'request_data',
        ...(error.failureId === null ? {} : { failureId: error.failureId }) }, { logToConsole: false });
    }
    throw error;
  }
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
