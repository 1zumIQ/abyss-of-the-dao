'use client';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import type { z } from 'zod';

import { failureLabel, type FailureOutcome } from '@daoyuan/monitoring/failure-facts';
import { readFailureIdHeader, readRayIdHeader } from '@daoyuan/monitoring/failure-reference';
import { readResponseJson, type RequestFailureReason } from '@daoyuan/monitoring/request-failure';
import { observeRequestLifetime, type RequestLifetimeFacts } from '@daoyuan/monitoring/request-lifetime';
import {
  noteWorkshopClientFailure,
  projectWorkshopError,
  reportWorkshopClientFailure,
  type WorkshopClientFailureContext,
} from '@daoyuan/workshop-observability/browser-reporter';
import type { WorkshopFailureSubsystem } from '@daoyuan/workshop-observability/failure/contract';

/**
 * The owner and fixed operation a request's failure is filed under: those of
 * the server handler that answers the same request. A client shared by many
 * requests never names them itself.
 */
export type WorkshopRequestReport = Readonly<{
  subsystem: WorkshopFailureSubsystem;
  /** The handler's fixed operation name, such as `list_queue`; never an ID. */
  operation: string;
}>;

/** What a client knows about a failed request besides the error it raises. */
export type WorkshopRequestFailureFacts = Readonly<{
  /** The request path; its query is not recorded. */
  endpoint?: string;
  /** Null when no response arrived. */
  status: number | null;
  code?: string | null;
  /** The server's failure ID and Ray ID, when a response carried them. */
  failureId?: string | null;
  requestId?: string | null;
  lifetime?: RequestLifetimeFacts;
  /** The write's known state effect; absent for a read. */
  outcome?: FailureOutcome;
  /** The caller aborted the request, so nothing failed. */
  cancelled?: boolean;
  /** An error status arrived without the server's own error envelope, such as a proxy's page. */
  unrecognized?: boolean;
}>;

/** How long a request ran and whether its page was hidden, in the words records are searched by. */
export function requestLifetimeProjection({ elapsedMs, pageHidden }: RequestLifetimeFacts) {
  return { durationMs: elapsedMs, classification: pageHidden ? 'page-hidden' : 'page-visible' };
}

/** The one reading of a request's facts as the record its event and its copied report share. */
export function workshopRequestFailureContext(
  error: unknown,
  report: WorkshopRequestReport,
  facts: WorkshopRequestFailureFacts,
): WorkshopClientFailureContext {
  const { endpoint, status, failureId, requestId, lifetime, outcome } = facts;
  const httpCode = failureLabel(facts.code);
  return {
    subsystem: report.subsystem,
    operation: report.operation,
    ...(endpoint === undefined ? {} : { endpoint: requestEndpoint(endpoint) }),
    ...(status === null ? {} : { httpStatus: status }),
    ...(httpCode === undefined ? {} : { httpCode }),
    ...(failureId == null ? {} : { failureId }),
    ...(requestId == null ? {} : { requestId }),
    ...(outcome === undefined ? {} : { outcome }),
    ...(lifetime === undefined ? {} : {
      errorProjection: {
        ...projectWorkshopError(error),
        ...requestLifetimeProjection(lifetime),
      },
    }),
  };
}

/**
 * Whether a failed request is nobody's fault to look at: its caller or its page
 * gave it up, or the server refused it with a definite 4xx. A 4xx in someone
 * else's words is no such refusal, except the edge's rate limit, which has no
 * envelope to answer with.
 */
function isExpectedRequestFailure(
  { status, outcome, lifetime, cancelled = false, unrecognized = false }: WorkshopRequestFailureFacts,
): boolean {
  if (cancelled || lifetime?.pageHidden === true) return true;
  return status !== null && status >= 400 && status < 500 && outcome !== 'unknown'
    && (!unrecognized || status === 429);
}

/**
 * Files a failed request once, under the caller's operation. An expected
 * failure is only named for the surface that shows it; every other one is
 * reported.
 */
export function recordWorkshopRequestFailure(
  error: unknown,
  report: WorkshopRequestReport,
  facts: WorkshopRequestFailureFacts,
): void {
  const context = workshopRequestFailureContext(error, report, facts);
  if (isExpectedRequestFailure(facts)) noteWorkshopClientFailure(error, context);
  else reportWorkshopClientFailure(error, context, { logToConsole: false });
}

/** What one exchange showed about its failure; the client states it in its own error class. */
export type WorkshopExchangeFailure<Rejection> = Readonly<{
  reason: RequestFailureReason;
  endpoint: string;
  /** Null when no response arrived. */
  status: number | null;
  /** The server's error envelope, when an error status carried one. */
  rejection: Rejection | null;
  /** An error status arrived without a JSON body, such as a proxy's error page. */
  unreadable: boolean;
  failureId: string | null;
  requestId: string | null;
  retryAfterMilliseconds: number | null;
  /** How long a request that got no response was pending. */
  lifetime?: RequestLifetimeFacts;
  cause?: unknown;
}>;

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

function requestEndpoint(target: string | URL): string {
  return typeof target === 'string' ? target.split('?', 1)[0]! : target.pathname;
}

/**
 * Sends one request and reads its versioned JSON answer. Every Workshop
 * client classifies a failure here, so one condition, such as a body that
 * stops early, has one reason whichever client met it. `fail` turns that into
 * the client's error and, for a write, its state effect; the failure is filed
 * under `report` before the caller sees it.
 */
export function exchangeWorkshopJson<Value, Rejection, Failure>(input: Readonly<{
  target: string | URL;
  init: RequestInit;
  response: z.ZodType<Value>;
  rejection: z.ZodType<Rejection>;
  /** Error statuses whose body may be a real outcome. Only a body `response` accepts is one. */
  outcomeStatuses?: readonly number[];
  /** Sends the request, for a read that carries its own credentials; the page's `fetch` otherwise. */
  fetch?: typeof fetch;
  /** The endpoint refuses with a status alone, so a 4xx without the envelope is still its own answer. */
  bodilessRefusals?: boolean;
  report: WorkshopRequestReport;
  fail: (failure: WorkshopExchangeFailure<Rejection>) => Readonly<{
    error: Failure;
    /** The code the client states for this failure. */
    code?: string | null;
    outcome?: FailureOutcome;
  }>;
}>): Effect.Effect<Value, Failure> {
  const endpoint = requestEndpoint(input.target);
  const exchanged = Effect.gen(function* () {
    const observed = yield* Effect.promise(() => observeRequestLifetime(() => (input.fetch ?? fetch)(input.target, input.init)));
    if (observed.status === 'rejected') {
      return yield* Effect.fail<WorkshopExchangeFailure<Rejection>>({
        reason: 'request-failed',
        endpoint,
        status: null,
        rejection: null,
        unreadable: false,
        failureId: null,
        requestId: null,
        retryAfterMilliseconds: null,
        lifetime: observed.lifetime,
        cause: observed.reason,
      });
    }
    const response = observed.value;
    const seen = {
      endpoint,
      status: response.status,
      rejection: null,
      unreadable: false,
      failureId: readFailureIdHeader(response.headers),
      requestId: readRayIdHeader(response.headers),
      retryAfterMilliseconds: parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
    } as const;
    const body = yield* Effect.result(readResponseJson(response));
    if (Result.isFailure(body)) {
      // An error status stays the answer; the unreadable body is only its cause.
      return yield* Effect.fail<WorkshopExchangeFailure<Rejection>>(response.ok
        ? { ...seen, ...body.failure }
        : { ...seen, reason: 'http-status', unreadable: true, cause: body.failure.cause });
    }
    const mayBeOutcome = !response.ok && input.outcomeStatuses?.includes(response.status) === true;
    const decoded = response.ok || mayBeOutcome ? input.response.safeParse(body.success) : null;
    if (decoded?.success) return decoded.data;
    if (response.ok) {
      return yield* Effect.fail<WorkshopExchangeFailure<Rejection>>({ ...seen, reason: 'response-incompatible', cause: decoded?.error });
    }
    const rejection = input.rejection.safeParse(body.success);
    if (rejection.success) {
      return yield* Effect.fail<WorkshopExchangeFailure<Rejection>>({ ...seen, reason: 'http-status', rejection: rejection.data });
    }
    return yield* Effect.fail<WorkshopExchangeFailure<Rejection>>(mayBeOutcome
      ? { ...seen, reason: 'response-incompatible', cause: decoded?.error }
      : { ...seen, reason: 'http-status', cause: rejection.error });
  });
  return exchanged.pipe(Effect.catch((failure) => Effect.suspend(() => {
    const { error, code, outcome } = input.fail(failure);
    recordWorkshopRequestFailure(error, input.report, {
      ...failure,
      code: code ?? null,
      ...(outcome === undefined ? {} : { outcome }),
      cancelled: input.init.signal?.aborted === true,
      unrecognized: failure.status !== null && failure.rejection === null && input.bodilessRefusals !== true,
    });
    return Effect.fail(error);
  })));
}
