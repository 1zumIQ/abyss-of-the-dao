import 'server-only';

import { evaluateBrowserWriteAttestation } from '@/platform/http/server';

import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  logAuthRequestFailure,
} from './response';

export type AuthRouteContext = Readonly<{
  /** Names the step that runs next; a failure report carries the last one named. */
  stage(name: string): void;
  /** Reports a service failure at the current stage and returns the route's failure response. */
  fail(error: unknown): Response;
}>;

export type AuthRouteDefinition<RouteRequest extends Request> = Readonly<{
  /** Names the route in failure reports. */
  operation: string;
  /** Rejects browser writes from other origins before any work. */
  attestation?: 'browser-write';
  /** Answers an unattested request; an Auth `FORBIDDEN` error by default. */
  forbidden?: (request: RouteRequest) => Response;
  /** Answers a service failure; an Auth `AUTH_UNAVAILABLE` error with the failure ID by default. */
  unavailable?: (failureId: string, request: RouteRequest) => Response;
  handler: (request: RouteRequest, context: AuthRouteContext) => Response | Promise<Response>;
}>;

/** Auth responses are private and uncached unless a route sets its own Cache-Control. */
function withNoStore(response: Response): Response {
  if (!response.headers.has('Cache-Control')) {
    for (const [name, value] of Object.entries(AUTH_NO_STORE_HEADERS)) response.headers.set(name, value);
  }
  return response;
}

/**
 * An Auth route handler with one failure boundary. It checks browser-write
 * attestation, tracks the step each request reaches, logs an unexpected
 * failure with that step and answers it with a correlated 503. Routes keep
 * only their own flow.
 */
export function defineAuthRoute<RouteRequest extends Request = Request>(
  definition: AuthRouteDefinition<RouteRequest>,
): (request: RouteRequest) => Promise<Response> {
  return async (request) => {
    if (definition.attestation === 'browser-write' && !evaluateBrowserWriteAttestation(request).ok) {
      return withNoStore(definition.forbidden?.(request) ?? authError('FORBIDDEN', 403));
    }
    let stage = 'config';
    const fail = (error: unknown): Response => {
      const failureId = logAuthRequestFailure(definition.operation, stage, error);
      return definition.unavailable?.(failureId, request) ?? authServiceUnavailable(failureId);
    };
    try {
      return withNoStore(await definition.handler(request, {
        stage: (name) => { stage = name; },
        fail,
      }));
    } catch (error) {
      return withNoStore(fail(error));
    }
  };
}
