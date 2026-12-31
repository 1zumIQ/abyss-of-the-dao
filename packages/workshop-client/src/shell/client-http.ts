'use client';
import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { translate, type Locale } from '@daoyuan/i18n/core';
import type { FailureOutcome } from '@daoyuan/monitoring/failure-facts';
import { requestFailureOutcome, requestFailureStage, type RequestFailureReason, type RequestFailureStage } from '@daoyuan/monitoring/request-failure';
import {
  exchangeWorkshopJson,
  recordWorkshopRequestFailure,
  workshopRequestFailureContext,
  WorkshopDataError,
  type WorkshopExchangeFailure,
  type WorkshopRequestReport,
} from '@daoyuan/workshop-client/data';
import { reportUnfiledWorkshopClientFailure, workshopClientFailureDetails } from '@daoyuan/workshop-observability/browser-reporter';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

import { messages } from './messages';

const WORKSHOP_MUTATION_HTTP_SCHEMA_VERSION = 1 as const;

export const workshopMutationErrorSchema = z.object({
  schemaVersion: z.literal(WORKSHOP_MUTATION_HTTP_SCHEMA_VERSION),
  data: z.object({
    code: z.string().min(1).max(96).optional(),
    message: z.string().min(1).max(256),
    outcomeUnknown: z.boolean().optional(),
  }),
});

const mutationOutcomeUnknownMessage =
  "The action was sent, but its outcome is unconfirmed. Reload the state and retry with the same content.";

/** How a write failed: like any request, or `not-sent` when the page refused to send it. */
export type WorkshopMutationFailureReason = RequestFailureReason | 'not-sent';

/** Where a write stopped, derived from its reason. */
export type WorkshopMutationFailureStage = RequestFailureStage | 'not-sent';

export function workshopMutationFailureStage(reason: WorkshopMutationFailureReason): WorkshopMutationFailureStage {
  return reason === 'not-sent' ? reason : requestFailureStage(reason);
}

export class WorkshopMutationError extends Error {
  readonly _tag = 'WorkshopMutationError';
  readonly stage: WorkshopMutationFailureStage;

  constructor(
    message: string,
    readonly status: number | null = null,
    readonly code: string | null = null,
    readonly outcomeUnknown = false,
    readonly failureId: string | null = null,
    options?: ErrorOptions,
    readonly reason: WorkshopMutationFailureReason = outcomeUnknown && status === null ? 'request-failed' : 'http-status',
  ) {
    super(message, options);
    this.name = 'WorkshopMutationError';
    this.stage = workshopMutationFailureStage(reason);
  }
}

/**
 * The transport facts the shared presenter and details need. Mutation clients
 * with their own error classes supply them instead of re-deriving outcomes.
 */
export type WorkshopMutationFailureFacts = Pick<WorkshopMutationError,
  'status' | 'code' | 'outcomeUnknown' | 'failureId' | 'stage'
>;

/**
 * The state effect of a failed write, as far as the request proves it. A
 * server error that does not say so proves nothing: the connection may have
 * dropped during the commit. The page's wording still follows
 * `outcomeUnknown`, which decides how the same command may be sent again.
 */
export function workshopMutationOutcome(
  facts: Pick<WorkshopMutationFailureFacts, 'outcomeUnknown' | 'stage' | 'status'>,
): FailureOutcome {
  if (facts.stage === 'not-sent') return 'not_submitted';
  return facts.outcomeUnknown ? 'unknown' : requestFailureOutcome('http-status', facts.status);
}

/** The code of a success whose returned state is not the command's outcome. */
export const WORKSHOP_MUTATION_OUTCOME_MISMATCH = 'MUTATION_OUTCOME_MISMATCH';

type WorkshopMutationFailureMessageKey = Extract<keyof typeof messages.en, `mutationfailure.${string}`>;

/**
 * The shared message key for a failure, or null when the caller's fallback
 * applies. Capability-specific codes are presented by their owning capability.
 */
function workshopMutationFailureMessageKey(facts: WorkshopMutationFailureFacts): WorkshopMutationFailureMessageKey | null {
  if (facts.code === WORKSHOP_MUTATION_OUTCOME_MISMATCH) return 'mutationfailure.outcomeMismatch';
  // Unknown outcomes keep the command's uncertainty; never imply a safe new attempt.
  if (facts.outcomeUnknown) {
    return facts.stage === 'transport' ? 'mutationfailure.networkUnconfirmed'
      : facts.stage === 'result' ? 'mutationfailure.incompleteState' : 'mutationfailure.outcomeUnconfirmed';
  }
  if (facts.status === 503 || facts.code === 'WORKSHOP_ACCESS_DENIED') return 'mutationfailure.serviceUnavailable';
  switch (facts.status) {
    case 401:
      return 'mutationfailure.sessionExpired';
    case 403:
      return 'mutationfailure.forbidden';
    case 409:
      return 'mutationfailure.stateChanged';
    case 413:
      return 'mutationfailure.tooLarge';
    case 415:
    case 422:
      return 'mutationfailure.invalidContent';
    case 429:
      return 'mutationfailure.rateLimited';
    default:
      return null;
  }
}

/** Present transport facts from any request client without copying its message catalogue. */
export function presentWorkshopMutationFailureFacts(
  facts: WorkshopMutationFailureFacts | null,
  fallback: string,
  locale: Locale = 'en',
): string {
  const key = facts === null ? null : workshopMutationFailureMessageKey(facts);
  return key === null ? fallback : translate(messages, locale, key);
}

/** Maps shared transport semantics to safe UI copy in the page locale. */
export function presentWorkshopMutationFailure(
  error: unknown,
  fallback: string,
  locale: Locale = 'en',
): string {
  return presentWorkshopMutationFailureFacts(error instanceof WorkshopMutationError ? error : null, fallback, locale);
}

/**
 * Copyable facts of a failed mutation, as its client filed it. `report` names
 * a failure raised around the request, such as an answer that belongs to
 * another command.
 */
export function workshopMutationFailureDetails(
  error: unknown,
  report: WorkshopRequestReport,
): WorkshopFailureDetailsData | null {
  return error instanceof WorkshopMutationError
    ? workshopClientFailureDetails(error, workshopRequestFailureContext(error, report, {
      status: error.status,
      code: error.code,
      failureId: error.failureId,
      outcome: workshopMutationOutcome(error),
    }))
    : null;
}

/** A page state its own code raised without a request, such as a missing sign-in. */
const PAGE_DATA_STATE: WorkshopRequestReport = { subsystem: 'observability', operation: 'show_page_data' };

/**
 * Copyable facts of a failed read, as its client filed it, whichever client
 * that is. A failure nothing named, such as a page's own exception, still
 * copies its cause chain.
 */
export function workshopDataFailureDetails(error: unknown): WorkshopFailureDetailsData {
  return workshopClientFailureDetails(error, error instanceof WorkshopDataError
    ? workshopRequestFailureContext(error, PAGE_DATA_STATE, error)
    : PAGE_DATA_STATE);
}

/** A refresh whose own code failed, outside any request its client filed. */
const REFRESH_PROJECTION: WorkshopRequestReport = { subsystem: 'observability', operation: 'refresh_projection' };

/** How the reload behind a committed command ended; a failed one keeps the read's own error. */
export type WorkshopProjectionRefresh = Readonly<{ ok: true }> | Readonly<{ ok: false; error: unknown }>;

/**
 * Keeps a committed command distinct from a later projection refresh. A failed
 * refresh only marks the command's view stale: its surface shows `error`, which
 * the read filed, and offers the read again.
 */
export const refreshWorkshopProjection = promiseFunction(Effect.fn('workshop-client.refresh-projection')(
  function* (refresh?: () => void | Promise<unknown>) {
    if (refresh === undefined) return { ok: true } as WorkshopProjectionRefresh;
    return yield* portStep(refresh).pipe(Effect.match({
      onSuccess: (): WorkshopProjectionRefresh => ({ ok: true }),
      onFailure: (error): WorkshopProjectionRefresh => {
        reportUnfiledWorkshopClientFailure(error, REFRESH_PROJECTION);
        return { ok: false, error };
      },
    }));
  },
));

type MutationExchangeFailure = WorkshopExchangeFailure<z.infer<typeof workshopMutationErrorSchema>>;

function mutationFailureMessage(failure: MutationExchangeFailure, outcomeUnknown: boolean, label: string): string {
  switch (failure.reason) {
    case 'request-failed':
      return "The network connection failed and the outcome is unconfirmed. Retry with the same content.";
    case 'response-incompatible':
      return "The server returned incomplete state. Reload the state.";
    default:
      if (outcomeUnknown) return mutationOutcomeUnknownMessage;
      if (failure.unreadable) return "The server returned an unrecognized response. Reload the state.";
      return failure.rejection?.data.message ?? `${label} did not complete. Reload the state.`;
  }
}

function mutationError(failure: MutationExchangeFailure, label: string): WorkshopMutationError {
  const { reason, status, rejection, cause } = failure;
  // Without an answer, or with a success that cannot be read, the write may have been applied.
  const outcomeUnknown = rejection === null
    ? requestFailureOutcome(reason, status) === 'unknown'
    : rejection.data.outcomeUnknown === true;
  return new WorkshopMutationError(
    mutationFailureMessage(failure, outcomeUnknown, label),
    status,
    rejection?.data.code ?? null,
    outcomeUnknown,
    failure.failureId,
    cause === undefined ? undefined : { cause },
    reason,
  );
}

export function sendWorkshopMutation<Result>(input: Readonly<{
  pathname: string;
  method?: 'DELETE' | 'POST' | 'PUT';
  body: unknown;
  idempotencyKey?: string;
  responseSchema: z.ZodType<Result>;
  operationLabel?: string;
  /** Names the action in its failure report as its server handler does. */
  report: WorkshopRequestReport;
}>): Promise<Result> {
  return runPromise(Effect.suspend(() => {
    const label = input.operationLabel ?? "Workshop action";
    const target = new URL(input.pathname, window.location.origin);
    if (target.origin !== window.location.origin) {
      const error = new WorkshopMutationError(`${label} can only be sent to the current site`, null, null, false, null, undefined, 'not-sent');
      recordWorkshopRequestFailure(error, input.report, { status: null, outcome: workshopMutationOutcome(error) });
      return Effect.fail(error);
    }
    return exchangeWorkshopJson({
      target,
      // Browsers attach the protected Origin header to this same-origin mutation;
      // application code cannot forge that header.
      init: {
        method: input.method ?? 'POST',
        mode: 'same-origin',
        credentials: 'same-origin',
        cache: 'no-store',
        referrer: window.location.href,
        referrerPolicy: 'same-origin',
        headers: {
          'Content-Type': 'application/json;charset=UTF-8',
          ...(input.idempotencyKey === undefined ? {} : { 'Idempotency-Key': input.idempotencyKey }),
        },
        body: JSON.stringify(input.body),
      },
      response: input.responseSchema,
      rejection: workshopMutationErrorSchema,
      report: input.report,
      fail: (failure) => {
        const error = mutationError(failure, label);
        return { error, code: error.code, outcome: workshopMutationOutcome(error) };
      },
    });
  }));
}
