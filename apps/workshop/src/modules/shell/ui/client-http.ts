'use client';
import { reportWorkshopClientFailure } from '@/platform/observability/browser-reporter';
import { z } from 'zod';
import { readWorkshopFailureId } from '@/platform/observability/support';

export const WORKSHOP_MUTATION_HTTP_SCHEMA_VERSION = 1 as const;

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

export class WorkshopMutationError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    readonly code: string | null = null,
    readonly outcomeUnknown = false,
    readonly failureId: string | null = null,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopMutationError';
  }
}

/** Maps shared transport semantics to safe UI copy. */
export function presentWorkshopMutationFailure(
  error: unknown,
  fallback: string,
): string {
  if (!(error instanceof WorkshopMutationError)) return fallback;
  // These messages are authored locally by sendWorkshopMutation; they never
  // originate from a response body and preserve the command's uncertainty.
  if (error.outcomeUnknown) return error.message;
  if (error.status === 503 || error.code === 'WORKSHOP_ACCESS_DENIED') {
    return "The service is temporarily unavailable. Try again later.";
  }
  switch (error.status) {
    case 401:
      return "Your session has expired. Sign in again and retry.";
    case 403:
      return "This account does not have permission to perform this action.";
    case 409:
      return "The server state has changed. Reload and retry.";
    case 413:
      return "The submitted content is too large. Adjust it and retry.";
    case 415:
    case 422:
      return "The submitted content does not meet the current requirements. Check it and retry.";
    case 429:
      return "Too many requests. Try again later.";
    default:
      return fallback;
  }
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
  responseSchema: z.ZodType<Result>;
  operationLabel?: string;
}>): Promise<Result> {
  try {
    const label = input.operationLabel ?? "Workshop action";
    const endpoint = new URL(input.pathname, window.location.origin);
    if (endpoint.origin !== window.location.origin) {
      throw new WorkshopMutationError(`${label} can only be sent to the current site`);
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
