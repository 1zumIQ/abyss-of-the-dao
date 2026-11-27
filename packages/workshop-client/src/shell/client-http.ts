'use client';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { z } from 'zod';
import { readWorkshopFailureId, type WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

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

/**
 * Where a mutation stopped: before sending (`not-sent`), in transport, while
 * reading the response, on a server rejection or on an incomplete success.
 */
export type WorkshopMutationFailureStage = 'not-sent' | 'transport' | 'response' | 'rejected' | 'result';

export class WorkshopMutationError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    readonly code: string | null = null,
    readonly outcomeUnknown = false,
    readonly failureId: string | null = null,
    options?: ErrorOptions,
    readonly stage: WorkshopMutationFailureStage = outcomeUnknown && status === null ? 'transport' : 'rejected',
  ) {
    super(message, options);
    this.name = 'WorkshopMutationError';
  }
}

/**
 * The transport facts the shared presenter and details need. Mutation clients
 * with their own error classes supply them instead of re-deriving outcomes.
 */
export type WorkshopMutationFailureFacts = Readonly<{
  status: number | null;
  code: string | null;
  outcomeUnknown: boolean;
  failureId: string | null;
  stage: WorkshopMutationFailureStage;
}>;

type WorkshopMutationFailureMessageKey = Extract<keyof typeof messages.en, `mutationfailure.${string}`>;

/**
 * The shared message key for a failure, or null when the caller's fallback
 * applies. Capability-specific codes are presented by their owning capability.
 */
function workshopMutationFailureMessageKey(facts: WorkshopMutationFailureFacts): WorkshopMutationFailureMessageKey | null {
  if (facts.code === 'MUTATION_OUTCOME_MISMATCH') return 'mutationfailure.outcomeMismatch';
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

export type WorkshopMutationFailureDetails = WorkshopFailureDetailsData;

/** Copyable facts of a failed mutation from any client's transport facts. */
export function workshopMutationFailureFactsDetails(
  facts: WorkshopMutationFailureFacts,
  operation: string,
): WorkshopMutationFailureDetails {
  return {
    failureId: facts.failureId,
    code: facts.code,
    operation,
    stage: facts.stage,
    httpStatus: facts.status,
    outcome: facts.stage === 'not-sent' ? 'not_sent' : facts.outcomeUnknown ? 'unconfirmed' : 'rejected',
  };
}

/**
 * Copyable facts of a failed mutation: the server failure ID for correlation,
 * the stable code and status, and whether the change may have been applied.
 */
export function workshopMutationFailureDetails(error: unknown, operation: string): WorkshopMutationFailureDetails | null {
  return error instanceof WorkshopMutationError ? workshopMutationFailureFactsDetails(error, operation) : null;
}

/** Keeps a committed command distinct from a later projection refresh. */
export async function refreshWorkshopProjection(
  refresh?: () => void | Promise<unknown>,
): Promise<boolean> {
  if (!refresh) return true;
  try {
    await refresh();
    return true;
  } catch {
    return false;
  }
}

export async function sendWorkshopMutation<Result>(input: Readonly<{
  pathname: string;
  method?: 'DELETE' | 'POST' | 'PUT';
  body: unknown;
  idempotencyKey?: string;
  responseSchema: z.ZodType<Result>;
  operationLabel?: string;
}>): Promise<Result> {
  try {
    const label = input.operationLabel ?? "Workshop action";
    const endpoint = new URL(input.pathname, window.location.origin);
    if (endpoint.origin !== window.location.origin) {
      throw new WorkshopMutationError(`${label} can only be sent to the current site`, null, null, false, null, undefined, 'not-sent');
    }

    let response: Response;
    try {
      response = await fetch(endpoint, {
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
      });
      // Browsers attach the protected Origin header to this same-origin mutation;
      // application code cannot forge that header.
    } catch (cause) {
      throw new WorkshopMutationError(
        "The network connection failed and the outcome is unconfirmed. Retry with the same content.",
        null,
        null,
        true,
        undefined,
        { cause },
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch (cause) {
      const outcomeUnknown = response.ok || response.status >= 500;
      throw new WorkshopMutationError(
        outcomeUnknown
          ? mutationOutcomeUnknownMessage
          : "The server returned an unrecognized response. Reload the state.",
        response.status,
        null,
        outcomeUnknown,
        readWorkshopFailureId(response.headers),
        { cause },
        'response',
      );
    }

    if (!response.ok) {
      const error = workshopMutationErrorSchema.safeParse(payload);
      const outcomeUnknown = error.success
        ? error.data.data.outcomeUnknown === true
        : response.status >= 500;
      throw new WorkshopMutationError(
        outcomeUnknown
          ? mutationOutcomeUnknownMessage
          : error.success
            ? error.data.data.message
            : `${label} did not complete. Reload the state.`,
        response.status,
        error.success ? error.data.data.code ?? null : null,
        outcomeUnknown,
        readWorkshopFailureId(response.headers),
        error.success ? undefined : { cause: error.error },
      );
    }

    const parsed = input.responseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new WorkshopMutationError(
        "The server returned incomplete state. Reload the state.",
        response.status,
        null,
        true,
        readWorkshopFailureId(response.headers),
        { cause: parsed.error },
        'result',
      );
    }
    return parsed.data;
  } catch (error) {
    if (error instanceof WorkshopMutationError && (error.status === null || error.status >= 500 || error.outcomeUnknown)) {
      reportWorkshopClientFailure(error, { subsystem: 'observability', operation: 'send_mutation',
        ...(error.failureId === null ? {} : { failureId: error.failureId }) }, { logToConsole: false });
    }
    throw error;
  }
}
