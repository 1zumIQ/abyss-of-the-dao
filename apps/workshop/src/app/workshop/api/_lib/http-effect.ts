import 'server-only';

import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { readFailureSpans, recordFailureSpans } from '@daoyuan/effect-kit/failure-spans';
import { runServerEffect } from '@daoyuan/monitoring/effect';
import { recordFailureRun, type FailureKind } from '@daoyuan/monitoring/failure-phase';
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

/** The projection belongs to this run. A rejected Promise can share its cause across requests. */
class WorkshopRouteFailure extends Data.TaggedError('WorkshopRouteFailure')<{
  readonly kind: FailureKind;
  readonly outcome: WorkshopHttpFailureOutcome;
  readonly cause: unknown;
}> {}

export type WorkshopRouteProjection = (error: unknown) => Response | WorkshopHttpFailureOutcome;

/** The upstream outages and timeouts a Workshop route declares. */
const UPSTREAM_CLASSIFICATIONS: ReadonlySet<string> = new Set([
  'database_connection',
  'database_capacity',
  'database_lock_unavailable',
  'database_serialization',
  'database_deadlock',
  'network_connection',
  'network_timeout',
  'provider_capacity',
  'provider_transient',
  'provider_response',
]);

/** Project each rejection once, including primitive throws. */
function projectFailure(cause: unknown, project: WorkshopRouteProjection): WorkshopRouteFailure {
  if (isWorkshopHttpRejection(cause)) {
    const { response } = cause;
    return new WorkshopRouteFailure({ cause, kind: 'failure', outcome: { response, status: response.status } });
  }
  try {
    const mapped = project(cause);
    const outcome = mapped instanceof Response ? { response: mapped, status: mapped.status } : mapped;
    const declared = outcome.status < 500 || UPSTREAM_CLASSIFICATIONS.has(readWorkshopFailurePhase(cause).classification);
    return new WorkshopRouteFailure({ cause, kind: declared ? 'failure' : 'defect', outcome });
  } catch (projectionError) {
    // Report the original failure even when the area's projection breaks.
    recordFailureRun(cause, 'defect', [projectionError]);
    const response = new Response(null, { status: 503, headers: WORKSHOP_API_NO_STORE_HEADERS });
    return new WorkshopRouteFailure({
      cause, kind: 'defect', outcome: { response, status: 503, code: 'SERVICE_UNAVAILABLE' },
    });
  }
}

/**
 * One stage of a route core. Its failure or defect, after the owner's own
 * mapping (such as a constraint violation to its domain error, which keeps the
 * original as `cause`), becomes the declared failure the area's projection
 * gives it, or a defect. A stage's own projected failure passes through.
 */
function workshopRouteEffect<Result>(
  stage: Effect.Effect<Result, unknown>,
  project: WorkshopRouteProjection,
  mapCause: (cause: unknown) => unknown = (cause) => cause,
): Effect.Effect<Result, WorkshopRouteFailure> {
  return stage.pipe(Effect.catchDefect(Effect.fail), Effect.catch((cause) => {
    if (cause instanceof WorkshopRouteFailure) {
      return cause.kind === 'failure' ? Effect.fail(cause) : Effect.die(cause);
    }
    const failure = projectFailure(mapCause(cause), project);
    return failure.kind === 'failure' ? Effect.fail(failure) : Effect.die(failure);
  }));
}

/** One step of a route core: a Promise from a service, repository or platform call. */
export function workshopRouteStep<Result>(
  step: () => Promise<Result>,
  project: WorkshopRouteProjection,
  mapCause: (cause: unknown) => unknown = (cause) => cause,
): Effect.Effect<Result, WorkshopRouteFailure> {
  return workshopRouteEffect(portStep(() => step()), project, mapCause);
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
export function runWorkshopRoute<Result>(
  core: Effect.Effect<Result, WorkshopRouteFailure>,
  { request, subsystem, operation, project, reporter = reportWorkshopFailure, runner }: WorkshopRouteOptions,
): Promise<Result | Response> {
  const answered = portStep(() => runServerEffect(core, runner === undefined ? {} : { runner })).pipe(
    Effect.catch((error) => Effect.sync(() => {
      // A defect thrown outside a route step has no projection yet.
      const failure = error instanceof WorkshopRouteFailure ? error : projectFailure(error, project);
      recordFailureSpans(failure.cause, readFailureSpans(error));
      recordFailureRun(failure.cause, failure.kind);
      return reportWorkshopHttpFailure(reporter, failure.cause, subsystem, operation, failure.outcome, request);
    })),
  );
  return runPromise(answered);
}

/**
 * The common route shape: one Effect that builds the response, named
 * `<owner>.<operation>` for traces and reports, its failures and defects
 * declared by the area's projection. An access guard succeeds with `null` to
 * let its route go on.
 */
export function respondWorkshopRoute<Result extends Response | null>(
  owner: string,
  read: Effect.Effect<Result, unknown>,
  options: WorkshopRouteOptions,
): Promise<Result | Response> {
  const core = Effect.fn(`${owner}.${options.operation}`)(() => workshopRouteEffect(read, options.project));
  return runWorkshopRoute(core(), options);
}
