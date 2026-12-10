import 'server-only';

import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { readFailureSpans, recordFailureSpans } from '@daoyuan/effect-kit/failure-spans';
import { runServerEffect } from '@daoyuan/monitoring/effect';
import { recordFailureRun } from '@daoyuan/monitoring/failure-phase';
import {
  isWorkshopHttpRejection,
  reportWorkshopHttpFailure,
  type WorkshopHttpFailureOutcome,
  type WorkshopHttpFailureReporter,
} from '@daoyuan/workshop-observability/failure';
import type { WorkshopFailureSubsystem } from '@daoyuan/workshop-observability/failure/contract';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { WORKSHOP_API_NO_STORE_HEADERS } from './http';

/**
 * The Effect boundary of Workshop route handlers. A handler's core is an
 * Effect whose error channel holds the failures it declares, each a
 * `WorkshopRouteFailure` carrying the response its area already answers with;
 * anything else is a defect. Both leave through `runServerEffect` and are
 * reported once with their failure ID, exactly as `mapAndReportWorkshopHttpFailure`
 * reports them: a declared client failure is a warning that never reaches
 * Sentry, a declared upstream failure and a defect are errors, and every
 * response keeps its status, body and headers, `X-DaoYuan-Failure-Id` included.
 */

/** What a declared route failure was, as a single-token label. */
export type WorkshopRouteFailureReason =
  | 'invalid_request'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'method_not_allowed'
  | 'conflict'
  | 'gone'
  | 'precondition_failed'
  | 'payload_too_large'
  | 'unsupported_media_type'
  | 'unprocessable'
  | 'rate_limited'
  | 'rejected'
  | 'upstream_unavailable'
  | 'deadline_exceeded';

/**
 * A failure a Workshop route declares: its area projects it to a client
 * status, or it is an upstream outage or a deadline the route names. The
 * outcome is the area's existing response; the cause is the failure as raised,
 * which the report describes.
 */
export class WorkshopRouteFailure extends Data.TaggedError('WorkshopRouteFailure')<{
  readonly reason: WorkshopRouteFailureReason;
  readonly outcome: WorkshopHttpFailureOutcome;
  readonly cause: unknown;
}> {}

/** An area's projection of a failure to its response, as `mapAndReportWorkshopHttpFailure` takes it. */
export type WorkshopRouteProjection = (error: unknown) => Response | WorkshopHttpFailureOutcome;

const CLIENT_REASONS: Readonly<Record<number, WorkshopRouteFailureReason>> = {
  400: 'invalid_request',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  405: 'method_not_allowed',
  409: 'conflict',
  410: 'gone',
  412: 'precondition_failed',
  413: 'payload_too_large',
  415: 'unsupported_media_type',
  422: 'unprocessable',
  429: 'rate_limited',
};

/** Classifications of a failure whose cause is outside the Workshop: a declared outage, not a bug. */
const UPSTREAM_CLASSIFICATIONS: ReadonlySet<string> = new Set([
  'database_connection',
  'database_capacity',
  'database_lock_unavailable',
  'database_serialization',
  'database_deadlock',
  'network_connection',
  'provider_capacity',
  'provider_transient',
  'provider_response',
]);

function outcomeOf(mapped: Response | WorkshopHttpFailureOutcome): WorkshopHttpFailureOutcome {
  return mapped instanceof Response ? { response: mapped, status: mapped.status } : mapped;
}

function upstreamReason(cause: unknown): WorkshopRouteFailureReason | undefined {
  const { classification } = readWorkshopFailurePhase(cause);
  if (classification === 'network_timeout') return 'deadline_exceeded';
  return UPSTREAM_CLASSIFICATIONS.has(classification) ? 'upstream_unavailable' : undefined;
}

/**
 * The declared failure `cause` is for a route answering with `project`, or
 * `undefined` for a defect. A rejection that already carries its response is
 * declared as it is; a client status is declared by its status; a server
 * status is declared only for an upstream outage or a timeout, read from the
 * cause's allowlisted classification.
 */
/** What the core already projected for a defect, so the boundary does not project it again. */
const projectedDefects = new WeakMap<object, WorkshopHttpFailureOutcome>();

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/** The answer when the area's projection itself throws: an empty, uncached 503. */
function unprojectedOutcome(): WorkshopHttpFailureOutcome {
  const response = new Response(null, { status: 503, headers: WORKSHOP_API_NO_STORE_HEADERS });
  return { response, status: 503, code: 'SERVICE_UNAVAILABLE' };
}

/**
 * Projects a failure once. A projection that throws must not replace the
 * failure it was projecting: the original stays the defect the route reports,
 * with the projection's error attached as related, and the route answers 503.
 */
function projectOnce(cause: unknown, project: WorkshopRouteProjection): WorkshopHttpFailureOutcome {
  const projected = isObject(cause) ? projectedDefects.get(cause) : undefined;
  if (projected !== undefined) return projected;
  try {
    return outcomeOf(project(cause));
  } catch (projectionError) {
    recordFailureRun(cause, 'defect', [projectionError]);
    const fallback = unprojectedOutcome();
    if (isObject(cause)) projectedDefects.set(cause, fallback);
    return fallback;
  }
}

/**
 * The declared failure `cause` is for a route answering with `project`, or
 * `undefined` for a defect. A rejection that already carries its response is
 * declared as it is; a client status is declared by its status; a server
 * status is declared only for an upstream outage or a timeout, read from the
 * cause's allowlisted classification. A defect keeps its projected outcome
 * for the boundary.
 */
function declareWorkshopRouteFailure(
  cause: unknown,
  project: WorkshopRouteProjection,
): WorkshopRouteFailure | undefined {
  if (cause instanceof WorkshopRouteFailure) return cause;
  if (isWorkshopHttpRejection(cause)) {
    const { response } = cause;
    return new WorkshopRouteFailure({
      reason: CLIENT_REASONS[response.status] ?? 'rejected',
      outcome: { response, status: response.status },
      cause,
    });
  }
  const outcome = projectOnce(cause, project);
  // A projection that threw leaves the failure a defect.
  if (isObject(cause) && projectedDefects.has(cause)) return undefined;
  const reason = outcome.status < 500 ? CLIENT_REASONS[outcome.status] ?? 'rejected' : upstreamReason(cause);
  if (reason !== undefined) return new WorkshopRouteFailure({ reason, outcome, cause });
  if (isObject(cause)) projectedDefects.set(cause, outcome);
  return undefined;
}

/**
 * One step of a route core: a Promise from a service, repository or platform
 * call. Its rejection, after the owner's own mapping (such as a constraint
 * violation to its domain error, which keeps the original as `cause`), becomes
 * the declared failure the area's projection gives it, or a defect.
 */
export function workshopRouteStep<Result>(
  step: () => Promise<Result>,
  project: WorkshopRouteProjection,
  mapCause: (cause: unknown) => unknown = (cause) => cause,
): Effect.Effect<Result, WorkshopRouteFailure> {
  return Effect.tryPromise({
    try: () => step(),
    // Classified below: declared failures stay typed, anything else dies as raised.
    catch: mapCause,
  }).pipe(Effect.catch((cause) => {
    const declared = declareWorkshopRouteFailure(cause, project);
    return declared === undefined ? Effect.die(cause) : Effect.fail(declared);
  }));
}

export type WorkshopRouteOptions = Readonly<{
  request: Request;
  subsystem: WorkshopFailureSubsystem;
  /** The fixed operation the report names, as before the route ran on Effect. */
  operation: string;
  /** Maps a defect to the area's response; usually its service-unavailable answer. */
  project: WorkshopRouteProjection;
  /** The reporter an area was given; the installed Workshop reporter by default. */
  reporter?: WorkshopHttpFailureReporter;
  runner?: EffectRunner;
}>;

/**
 * Runs a route core, or one stage of it that a route reports under its own
 * operation, and resolves with its result. A declared failure answers
 * with its outcome and is reported under its cause, which keeps the failure's
 * identity, its kind and the core's span names; a defect is projected and
 * reported as raised. The run takes no signal: a client that disconnects does
 * not stop the route, as before.
 */
export async function runWorkshopRoute<Result>(
  core: Effect.Effect<Result, WorkshopRouteFailure>,
  { request, subsystem, operation, project, reporter = reportWorkshopFailure, runner }: WorkshopRouteOptions,
): Promise<Result | Response> {
  try {
    return await runServerEffect(core, runner === undefined ? {} : { runner });
  } catch (error) {
    if (!(error instanceof WorkshopRouteFailure)) {
      return reportWorkshopHttpFailure(reporter, error, subsystem, operation, projectOnce(error, project), request);
    }
    // The report describes the failure as raised, named by the core's spans.
    recordFailureSpans(error.cause, readFailureSpans(error));
    recordFailureRun(error.cause, 'failure');
    return reportWorkshopHttpFailure(reporter, error.cause, subsystem, operation, error.outcome, request);
  }
}

/**
 * The common route shape: one Promise that builds the response, named
 * `<owner>.<operation>` for traces and reports, its failures declared by the
 * area's projection. An access guard resolves `null` to let its route go on.
 */
export function respondWorkshopRoute<Result extends Response | null>(
  owner: string,
  read: () => Promise<Result>,
  options: WorkshopRouteOptions,
): Promise<Result | Response> {
  const core = Effect.fn(`${owner}.${options.operation}`)(() => workshopRouteStep(read, options.project));
  return runWorkshopRoute(core(), options);
}
