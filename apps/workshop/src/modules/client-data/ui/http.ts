'use client';
import { reportWorkshopClientFailure } from '@/platform/observability/browser-reporter';
import { z } from 'zod';
import { readWorkshopFailureId } from '@/platform/observability/support';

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

/**
 * Correlates a rejected fetch without its query: the request path, milliseconds
 * until rejection and whether the page fired `pagehide` while it was pending.
 */
type WorkshopDataRequestCorrelation = Readonly<{ endpoint: string; elapsedMs: number; pageHidden: boolean }>;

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
  try {
    return await response.json() as unknown;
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
    let response: Response;
    // Separates document teardown, such as a reload while a slow read is
    // pending, from transport loss when the browser rejects the fetch.
    const startedAt = performance.now();
    let pageHidden = false;
    const onPageHide = () => {
      pageHidden = true;
    };
    globalThis.addEventListener?.('pagehide', onPageHide);
    try {
      response = await fetch(pathname, {
        cache: options?.cache ?? 'no-store',
        credentials: options?.credentials ?? 'same-origin',
        headers: { Accept: 'application/json' },
      });
    } catch (cause) {
      const request = {
        endpoint: pathname.split('?', 1)[0]!,
        elapsedMs: Math.round(performance.now() - startedAt),
        pageHidden,
      };
      throw new WorkshopDataError(
        'network',
        "The network connection was interrupted. Try again later.",
        undefined,
        undefined,
        undefined,
        undefined,
        { cause, request },
      );
    } finally {
      globalThis.removeEventListener?.('pagehide', onPageHide);
    }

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
