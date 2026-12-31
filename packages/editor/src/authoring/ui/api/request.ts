'use client';
import * as z from 'zod';

import { runPromise } from '@daoyuan/effect-kit/run';
import {
  workshopAuthoringErrorCodeSchema,
  workshopAuthoringErrorPresentation,
} from '@daoyuan/editor/domain/contracts';
import {
  exchangeWorkshopJson,
  requestWorkshopData,
  workshopDataErrorEnvelopeSchema,
  type WorkshopExchangeFailure,
  type WorkshopRequestReport,
} from '@daoyuan/workshop-client/data';

import {
  authoringMutationOutcome,
  WorkshopAuthoringApiError,
  DraftMutationRequestError,
  DraftRevisionConflictError,
} from '../failures';
export {
  WorkshopAuthoringApiError,
  WorkshopAuthoringValidationError,
  presentWorkshopAuthoringFailure,
} from '../failures';

/** The authoring handler that answers a request, which its failure report names. */
export function authoring(operation: string): WorkshopRequestReport {
  return { subsystem: 'authoring', operation };
}

export function encoded(value: string): string {
  return encodeURIComponent(value);
}

export function draftPath(draftId: string, suffix = ''): string {
  return `/workshop/api/drafts/${encoded(draftId)}${suffix}`;
}

export function jsonRequest(method: string, body: unknown): RequestInit {
  return {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  };
}

/**
 * A 5xx mutation response leaves the outcome uncertain unless its code reports
 * a definitive failure that committed nothing.
 */
export function mutationFailureError(
  status: number,
  code: string,
  message: string,
  failureId: string | null,
  retryAfterMilliseconds: number | null = null,
  options?: ErrorOptions,
): DraftMutationRequestError | WorkshopAuthoringApiError {
  if (status >= 500 && code !== 'NORMALIZATION_PROVIDER_UNAVAILABLE') {
    const authoringCode = workshopAuthoringErrorCodeSchema.safeParse(code);
    if (!authoringCode.success || workshopAuthoringErrorPresentation[authoringCode.data].status !== status) {
      return new DraftMutationRequestError(message, true, failureId, code, options, status);
    }
  }
  return new WorkshopAuthoringApiError(status, code, message, failureId, retryAfterMilliseconds, options);
}

type DraftMutationFailure = DraftMutationRequestError | DraftRevisionConflictError | WorkshopAuthoringApiError;

/** The authoring error of a write that failed: a definite refusal, or an outcome the Draft must confirm. */
function draftMutationFailure(
  failure: WorkshopExchangeFailure<z.infer<typeof workshopDataErrorEnvelopeSchema>>,
): DraftMutationFailure {
  const { reason, status, rejection, failureId, cause } = failure;
  const options = cause === undefined ? undefined : { cause };
  const uncertain = (message: string) => (
    new DraftMutationRequestError(message, true, failureId, null, options, status, reason)
  );
  if (status === null) return uncertain("The network connection was interrupted. Confirming the save result.");
  if (reason === 'response-incompatible') {
    return uncertain(status < 400
      ? "The server returned incompatible Workshop data"
      : "The server returned an incompatible submission result");
  }
  if (reason !== 'http-status' || failure.unreadable) return uncertain("The server returned an unrecognized response");
  const code = rejection?.data.code ?? 'SERVICE_UNAVAILABLE';
  const message = rejection?.data.message ?? "The Workshop service is temporarily unavailable";
  if (status === 409 && (code === 'DRAFT_REVISION_CONFLICT' || code === 'VALIDATION_RUN_STALE')) {
    return new DraftRevisionConflictError(message, failureId, undefined, status);
  }
  return mutationFailureError(status, code, message, failureId, failure.retryAfterMilliseconds, options);
}

/**
 * Sends one authoring request. A read is a Workshop data read; a write fails
 * with the authoring errors the Draft coordinator acts on. `report` names the
 * request as its server handler does.
 */
function requestDecodedData<Value>(
  pathname: string,
  response: z.ZodType<Value>,
  report: WorkshopRequestReport,
  init?: RequestInit,
  outcomeStatuses: readonly number[] = [],
): Promise<Value> {
  if (init?.method === undefined || init.method === 'GET') return requestWorkshopData(pathname, response, report, init);
  return runPromise(exchangeWorkshopJson({
    target: pathname,
    init: { credentials: 'same-origin', cache: 'no-store', ...init },
    response,
    rejection: workshopDataErrorEnvelopeSchema,
    outcomeStatuses,
    report,
    fail: (failure) => {
      const error = draftMutationFailure(failure);
      return { error, code: failure.rejection?.data.code, outcome: authoringMutationOutcome(error) };
    },
  }));
}

export function requestData<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
  report: WorkshopRequestReport,
  init?: RequestInit,
): Promise<Value> {
  return requestDecodedData(
    pathname,
    z.object({ schemaVersion: z.literal(1), data: schema }).transform(({ data }) => data as Value),
    report,
    init,
  );
}

/** Reads or sends with a schema for the whole envelope, such as one that carries its own version. */
export function requestEnvelope<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
  report: WorkshopRequestReport,
  init?: RequestInit,
  /** Error statuses that may carry a real submission outcome; only a body `schema` accepts is one. */
  outcomeStatuses: readonly number[] = [],
): Promise<Value> {
  return requestDecodedData(pathname, schema, report, init, outcomeStatuses);
}
