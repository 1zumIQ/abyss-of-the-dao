'use client';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  workshopAuthoringErrorCodeSchema,
  workshopAuthoringErrorPresentation,
} from '@daoyuan/editor/domain/contracts';
import { reportWorkshopClientFailure, type WorkshopClientFailureContext } from '@daoyuan/workshop-observability/browser-reporter';
import { z } from 'zod';
import { readRayIdHeader } from '@daoyuan/monitoring/failure-reference';
import { readWorkshopFailureId } from '@daoyuan/workshop-observability/support';

import {
  parseRetryAfterMilliseconds,
  WorkshopDataError,
} from '@daoyuan/workshop-client/data';

import {
  WorkshopAuthoringApiError,
  DraftMutationRequestError,
  DraftRevisionConflictError,
  recordAuthoringRequestFailure,
} from '../failures';
export {
  WorkshopAuthoringApiError,
  WorkshopAuthoringValidationError,
  presentWorkshopAuthoringFailure,
} from '../failures';

const envelopeSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.unknown(),
});

const errorEnvelopeSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    code: z.string(),
    message: z.string().min(1),
  }),
});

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

type DecodeResult<Value> =
  | Readonly<{ success: true; data: Value }>
  | Readonly<{ success: false; error?: unknown }>;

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

function requestDecodedData<Value>(
  pathname: string,
  decode: (body: unknown) => DecodeResult<Value>,
  init?: RequestInit,
  acceptedOutcomeStatuses: readonly number[] = [],
): Promise<Value> {
  // The response's Ray ID locates its Worker invocation even without a failure record.
  let requestId: string | null = null;
  const mutating = Boolean(init?.method && init.method !== 'GET');
  return runPromise(Effect.gen(function* () {
    const response = yield* portStep(() => fetch(pathname, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
    })).pipe(Effect.mapError((cause) => {
      if (!mutating) {
        return new WorkshopDataError(
          'network',
          "The network connection was interrupted. Try again later.",
          undefined,
          undefined,
          undefined,
          undefined,
          { cause },
        );
      }
      return new DraftMutationRequestError("The network connection was interrupted. Confirming the save result.", true, undefined, undefined, { cause });
    }));
    const failureId = readWorkshopFailureId(response.headers);
    requestId = readRayIdHeader(response.headers);
    const body: unknown = yield* portStep(() => response.json()).pipe(Effect.mapError((cause) => {
      if (!mutating) {
        if (!response.ok) {
          return new WorkshopDataError(
            'http',
            "The Workshop service is temporarily unavailable",
            response.status,
            'SERVICE_UNAVAILABLE',
            parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
            failureId,
            { cause },
          );
        }
        return new WorkshopDataError(
          'decode',
          "The server returned unrecognized Workshop data",
          response.status,
          undefined,
          undefined,
          failureId,
          { cause },
        );
      }
      return new DraftMutationRequestError(
        "The server returned an unrecognized response", true, failureId, undefined, { cause },
        response.status, 'response',
      );
    }));
    return yield* Effect.try({
      try: () => decodedResponse(response, body, failureId, mutating, decode, acceptedOutcomeStatuses),
      catch: (error) => error,
    });
  }).pipe(Effect.tapError((error) => Effect.sync(() => {
    reportRequestFailure(error, pathname, requestId);
  }))));
}

/** The decoded data of a read response, or the failure it reports. */
function decodedResponse<Value>(
  response: Response,
  body: unknown,
  failureId: string | null,
  mutating: boolean,
  decode: (body: unknown) => DecodeResult<Value>,
  acceptedOutcomeStatuses: readonly number[],
): Value {
  // A non-2xx status may carry a real submission outcome. Only a validated
  // outcome bypasses the standard error envelope; status alone is not evidence.
  const parsed = response.ok || acceptedOutcomeStatuses.includes(response.status)
    ? decode(body)
    : { success: false } as const;
  if (parsed.success) return parsed.data;
  if (!response.ok) {
    const error = errorEnvelopeSchema.safeParse(body);
    if (!error.success && mutating && acceptedOutcomeStatuses.includes(response.status)) {
      throw new DraftMutationRequestError("The server returned an incompatible submission result", true, failureId, null, { cause: parsed.error ?? error.error }, response.status, 'result');
    }
    const code = error.success ? error.data.data.code : 'SERVICE_UNAVAILABLE';
    const message = error.success ? error.data.data.message : "The Workshop service is temporarily unavailable";
    if (!mutating) {
      throw new WorkshopDataError(
        'http',
        message,
        response.status,
        code,
        parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
        failureId,
        error.success ? undefined : { cause: error.error },
      );
    }
    if (
      response.status === 409
      && (code === 'DRAFT_REVISION_CONFLICT' || code === 'VALIDATION_RUN_STALE')
    ) {
      throw new DraftRevisionConflictError(message, failureId);
    }
    throw mutationFailureError(
      response.status, code, message, failureId,
      parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
      error.success ? undefined : { cause: error.error },
    );
  }
  if (!mutating) {
    throw new WorkshopDataError(
      'decode',
      "The server returned incompatible Workshop data",
      response.status,
      undefined,
      undefined,
      failureId,
      { cause: parsed.error },
    );
  }
  throw new DraftMutationRequestError("The server returned incompatible Workshop data", true, failureId, null, { cause: parsed.error }, response.status, 'result');
}

/** Records a failed request for the surface that shows it, and reports the ones nobody can fix by retrying. */
function reportRequestFailure(error: unknown, pathname: string, requestId: string | null): void {
  if (error instanceof DraftMutationRequestError || error instanceof WorkshopDataError
    || error instanceof WorkshopAuthoringApiError || error instanceof DraftRevisionConflictError) {
    const report: WorkshopClientFailureContext = { subsystem: 'authoring', operation: 'authoring_request',
      endpoint: pathname,
      ...(requestId === null ? {} : { requestId }),
      ...(error.failureId === null ? {} : { failureId: error.failureId }) };
    // A surface that shows this failure sends it under the same context.
    recordAuthoringRequestFailure(error, report);
    if (error instanceof DraftMutationRequestError
      || (error instanceof WorkshopDataError && (error.kind !== 'http' || (error.status ?? 0) >= 500))
      || (error instanceof WorkshopAuthoringApiError && error.status >= 500)) {
      reportWorkshopClientFailure(error, report, { logToConsole: false });
    }
  }
}

export function requestData<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
  init?: RequestInit,
): Promise<Value> {
  return requestDecodedData(pathname, (body) => {
    const envelope = envelopeSchema.safeParse(body);
    return envelope.success
      ? schema.safeParse(envelope.data.data)
      : { success: false, error: envelope.error };
  }, init);
}

export function requestVersionedData<Value>(
  pathname: string,
  envelopeReader: z.ZodType<Value>,
  init?: RequestInit,
): Promise<Value> {
  return requestDecodedData(
    pathname,
    (body) => envelopeReader.safeParse(body),
    init,
  );
}

export function requestEnvelope<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
  init?: RequestInit,
  acceptedOutcomeStatuses: readonly number[] = [],
): Promise<Value> {
  return requestDecodedData(pathname, (body) => schema.safeParse(body), init, acceptedOutcomeStatuses);
}
