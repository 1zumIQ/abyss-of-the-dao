'use client';
import { runPromise } from '@daoyuan/effect-kit/run';
import { requestFailureStage, type RequestFailureReason, type RequestFailureStage } from '@daoyuan/monitoring/request-failure';
import type { RequestLifetimeFacts } from '@daoyuan/monitoring/request-lifetime';
import { noteWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import * as z from 'zod';

import {
  exchangeWorkshopJson,
  workshopRequestFailureContext,
  type WorkshopExchangeFailure,
  type WorkshopRequestReport,
} from './request-exchange';

export const workshopDataErrorEnvelopeSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    code: z.string(),
    message: z.string().min(1),
  }),
});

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

/** A failed Workshop data read. */
export class WorkshopDataError extends Error {
  readonly _tag = 'WorkshopDataError';
  readonly stage: RequestFailureStage;
  /** The failed request; reported with the error's own properties. */
  readonly request?: WorkshopDataRequestCorrelation;

  constructor(
    readonly reason: RequestFailureReason,
    message: string,
    readonly status: number | null = null,
    readonly code: string | null = null,
    readonly retryAfterMilliseconds: number | null = null,
    readonly failureId: string | null = null,
    options?: ErrorOptions & Readonly<{ request?: WorkshopDataRequestCorrelation }>,
  ) {
    super(message, options);
    this.name = 'WorkshopDataError';
    this.stage = requestFailureStage(reason);
    if (options?.request !== undefined) this.request = options.request;
  }
}

export function isRetryableWorkshopDataError(error: unknown): boolean {
  return error instanceof WorkshopDataError
    && (workshopDataFailureKind(error) === 'network' || error.status === 503);
}

const READ_FAILURE_MESSAGES: Readonly<Record<RequestFailureReason, string>> = {
  'request-failed': "The network connection was interrupted. Try again later.",
  'response-interrupted': "Workshop data transfer was interrupted. Try again later.",
  'response-not-json': "The server returned unrecognized Workshop data",
  'response-incompatible': "The server returned incompatible Workshop data",
  'http-status': "The Workshop service is temporarily unavailable",
};

function readError(
  failure: WorkshopExchangeFailure<z.infer<typeof workshopDataErrorEnvelopeSchema>>,
): WorkshopDataError {
  const { reason, endpoint, status, rejection, requestId, lifetime, cause } = failure;
  return new WorkshopDataError(
    reason,
    rejection?.data.message ?? READ_FAILURE_MESSAGES[reason],
    status,
    rejection?.data.code ?? null,
    reason === 'http-status' ? failure.retryAfterMilliseconds : null,
    failure.failureId,
    {
      ...(cause === undefined ? {} : { cause }),
      request: { endpoint, ...(requestId === null ? {} : { requestId }), ...lifetime },
    },
  );
}

/**
 * Reads Workshop data. `report` names the read as its server handler does; a
 * failure is filed under it once, here, and surfaces only show it.
 */
export function requestWorkshopData<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
  report: WorkshopRequestReport,
  options?: Pick<RequestInit, 'cache' | 'credentials' | 'signal'>
    & Pick<Parameters<typeof exchangeWorkshopJson>[0], 'fetch' | 'bodilessRefusals'>,
): Promise<Value> {
  return runPromise(exchangeWorkshopJson({
    target: pathname,
    init: {
      cache: options?.cache ?? 'no-store',
      credentials: options?.credentials ?? 'same-origin',
      headers: { Accept: 'application/json' },
      ...(options?.signal == null ? {} : { signal: options.signal }),
    },
    response: schema,
    rejection: workshopDataErrorEnvelopeSchema,
    ...(options?.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options?.bodilessRefusals === undefined ? {} : { bodilessRefusals: options.bodilessRefusals }),
    report,
    fail: (failure) => {
      const error = readError(failure);
      return { error, code: error.code };
    },
  }));
}

/**
 * A complete answer that contradicts what the page asked for or already
 * shows, such as another revision. Its surface asks for a reload, so it is
 * named after the read and not reported.
 */
export function workshopDataMismatch(
  message: string,
  report: WorkshopRequestReport,
  options: Readonly<{ code?: string }> = {},
): WorkshopDataError {
  const error = new WorkshopDataError('response-incompatible', message, 200, options.code ?? null);
  noteWorkshopClientFailure(error, workshopRequestFailureContext(error, report, error));
  return error;
}

export function workshopDataFailureKind(
  error: unknown,
): WorkshopDataFailureKind {
  if (!(error instanceof WorkshopDataError)) return 'unexpected';
  switch (error.reason) {
    // A body that stopped early was lost on the way, like a request without a response.
    case 'request-failed':
    case 'response-interrupted':
      return 'network';
    case 'response-not-json':
    case 'response-incompatible':
      return 'contract';
  }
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
