import 'server-only';

import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { evaluateBrowserWriteAttestation } from '@/platform/http/server';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { RequestBodyReadFailed } from '@daoyuan/http/request-body';

import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  logAuthRequestFailure,
} from './response';

type AuthRouteContext = Readonly<{
  /** Names the step that runs next; a failure report carries the last one named. */
  stage(name: string): void;
  /** Reports a service failure at the current stage and returns the route's failure response. */
  fail(error: unknown): Response;
}>;

type AuthRouteDefinition<RouteRequest extends Request> = Readonly<{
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

/** A browser write from another origin: answered before any work, and not a failure to report. */
class AuthWriteNotAttested extends Data.TaggedError('AuthWriteNotAttested') {}

/** The client closed the connection while the route read its body, so nobody receives the answer. */
function isClientDisconnect(error: unknown): boolean {
  return error instanceof RequestBodyReadFailed && error.reason === 'client-disconnected';
}

/** Auth responses are private and uncached unless a route sets its own Cache-Control. */
function withNoStore(response: Response): Response {
  if (!response.headers.has('Cache-Control')) {
    for (const [name, value] of Object.entries(AUTH_NO_STORE_HEADERS)) response.headers.set(name, value);
  }
  return response;
}

/**
 * An Auth route handler with one failure boundary. It checks browser-write
 * attestation, tracks the step each request reaches, and answers a service
 * failure with a correlated 503. Its core is an Effect named
 * `wiki.auth.<operation>`: an unattested write is its one declared failure,
 * answered without a report; a service failure the route names through `fail`
 * is reported at its step; a client that disconnected before its body was read
 * is answered as an unacceptable request, without a report; anything else the
 * route throws is a defect, reported once at the step it reached. Routes keep only their own flow.
 */
export function defineAuthRoute<RouteRequest extends Request = Request>(
  definition: AuthRouteDefinition<RouteRequest>,
): (request: RouteRequest) => Promise<Response> {
  const respond = Effect.fn(`wiki.auth.${definition.operation}`)(function* (
    request: RouteRequest,
    context: AuthRouteContext,
  ) {
    if (definition.attestation === 'browser-write' && !evaluateBrowserWriteAttestation(request).ok) {
      return yield* new AuthWriteNotAttested();
    }
    // The route's flow is Promise code: a rejection it did not answer is a defect.
    return yield* Effect.promise(async () => definition.handler(request, context));
  });

  return (request) => runPromise(Effect.gen(function* () {
    let stage = 'config';
    const fail = (error: unknown): Response => {
      const failureId = logAuthRequestFailure(definition.operation, stage, request, error);
      return definition.unavailable?.(failureId, request) ?? authServiceUnavailable(failureId);
    };
    const core = respond(request, { stage: (name) => { stage = name; }, fail }).pipe(
      Effect.catchTag('AuthWriteNotAttested', () => Effect.sync(() => (
        definition.forbidden?.(request) ?? authError('FORBIDDEN', 403)
      ))),
    );
    // A defect the server boundary recorded answers with the route's unavailable response.
    return yield* portStep(() => runPromise(core)).pipe(
      Effect.map(withNoStore),
      Effect.catch((defect) => Effect.sync(() => withNoStore(
        isClientDisconnect(defect) ? authError('INVALID_REQUEST', 400) : fail(defect),
      ))),
    );
  }));
}
