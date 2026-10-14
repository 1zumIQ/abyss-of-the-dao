'use client';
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

export class WorkshopDataError extends Error {
  constructor(
    readonly kind: WorkshopDataErrorKind,
    message: string,
    readonly status: number | null = null,
    readonly code: string | null = null,
    readonly retryAfterMilliseconds: number | null = null,
    readonly failureId: string | null = null,
  ) {
    super(message);
    this.name = 'WorkshopDataError';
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
  } catch {
    throw new WorkshopDataError(
      'decode',
      "The server returned unrecognized Workshop data",
      response.status,
      null,
      null,
      readWorkshopFailureId(response.headers),
    );
  }
}

export async function requestWorkshopData<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
  options?: Pick<RequestInit, 'cache' | 'credentials'>,
): Promise<Value> {
  let response: Response;
  try {
    response = await fetch(pathname, {
      cache: options?.cache ?? 'no-store',
      credentials: options?.credentials ?? 'same-origin',
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new WorkshopDataError('network', "The network connection was interrupted. Try again later.");
  }

  if (!response.ok) {
    let raw: unknown = null;
    try {
      raw = await response.json() as unknown;
    } catch {
      // Status and Retry-After remain authoritative even when an intermediary
      // returns an empty or non-JSON error body.
    }
    const parsed = errorEnvelopeSchema.safeParse(raw);
    throw new WorkshopDataError(
      'http',
      parsed.success ? parsed.data.data.message : "The Workshop service is temporarily unavailable",
      response.status,
      parsed.success ? parsed.data.data.code : null,
      parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
      readWorkshopFailureId(response.headers),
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
    );
  }
  return parsed.data;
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

export function workshopDataAccessKind(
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
