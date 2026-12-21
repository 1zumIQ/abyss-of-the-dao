import 'server-only';

import * as Cause from 'effect/Cause';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { causeReport, distinctFailures, type CauseFailure } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { recordFailureSpans } from '@daoyuan/effect-kit/failure-spans';
import { recordFailureRun, type FailureKind } from '@daoyuan/monitoring/failure-phase';
import {
  isWorkshopHttpRejection,
  reportWorkshopHttpFailure,
  type WorkshopHttpFailureOutcome,
  type WorkshopHttpFailureReporter,
} from '@daoyuan/workshop-observability/failure';
import type { WorkshopFailureSubsystem } from '@daoyuan/workshop-observability/failure/contract';
import {
  isUpstreamWorkshopFailure,
  readWorkshopFailurePhase,
} from '@daoyuan/workshop-observability/server/failure-phase';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { WORKSHOP_API_NO_STORE_HEADERS } from './http';

/** The projection belongs to this run. A rejected Promise can share its cause across requests. */
class WorkshopRouteFailure extends Data.TaggedError('WorkshopRouteFailure')<{
  readonly kind: FailureKind;
  readonly outcome: WorkshopHttpFailureOutcome;
  readonly cause: unknown;
  /** The span names the failure was raised under, innermost first. */
  readonly spans: readonly string[];
  /** The run's other failures, such as a finalizer that failed too; the report lists them beside it. */
  readonly related: readonly CauseFailure[];
}> {}

export type WorkshopRouteProjection = (error: unknown) => Response | WorkshopHttpFailureOutcome;

function ownProperty(value: object, key: string): unknown {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor !== undefined && 'value' in descriptor ? descriptor.value : undefined;
  } catch {
    // A hostile getter or proxy declares nothing; the failure is then a defect.
    return undefined;
  }
}

/**
 * Whether a value in a route's error channel is a failure the route declares.
 * An Effect stage declares its failures as tagged errors, but a Promise port
 * cannot type what it rejects with, so the value itself decides, never the
 * status the area answers with. Declared are a completed HTTP rejection, a
 * tagged error, an error a capability raised with its own `code` (the domain
 * errors the area projections map) and an upstream outage or timeout. Anything
 * else is a defect: a built-in error such as a `TypeError`, a primitive, or a
 * driver or provider fault no owner mapped (a constraint violation, a schema,
 * configuration or integrity fault).
 */
function isDeclaredRouteFailure(error: unknown): boolean {
  if (isWorkshopHttpRejection(error) || isUpstreamWorkshopFailure(error)) return true;
  if (typeof error !== 'object' || error === null) return false;
  if (typeof ownProperty(error, '_tag') === 'string') return true;
  const code = ownProperty(error, 'code');
  // A driver or runtime code (a SQLSTATE, a configuration code) names a fault, not a domain outcome.
  return typeof code === 'string' && code !== readWorkshopFailurePhase(error).code;
}

/** Each other failure as raised: a stage's projected failure stands for its original and what failed beside it. */
function relatedFailures(failures: readonly CauseFailure[]): readonly CauseFailure[] {
  return failures.flatMap((failure) => failure.error instanceof WorkshopRouteFailure
    ? [{ kind: failure.error.kind, error: failure.error.cause, spans: failure.error.spans }, ...failure.error.related]
    : [failure]);
}

/** Projects a failure once, including a primitive throw. */
function projectFailure(
  failure: CauseFailure,
  related: readonly CauseFailure[],
  project: WorkshopRouteProjection,
): WorkshopRouteFailure {
  const { error: cause, kind, spans } = failure;
  if (isWorkshopHttpRejection(cause)) {
    const { response } = cause;
    return new WorkshopRouteFailure({ cause, kind: 'failure', outcome: { response, status: response.status }, spans, related });
  }
  try {
    const mapped = project(cause);
    const outcome = mapped instanceof Response ? { response: mapped, status: mapped.status } : mapped;
    return new WorkshopRouteFailure({ cause, kind, outcome, spans, related });
  } catch (projectionError) {
    // Report the original failure even when the area's projection breaks, with the projection's own failure beside it.
    const response = new Response(null, { status: 503, headers: WORKSHOP_API_NO_STORE_HEADERS });
    return new WorkshopRouteFailure({
      cause,
      kind: 'defect',
      outcome: { response, status: 503, code: 'SERVICE_UNAVAILABLE' },
      spans,
      related: [{ kind: 'defect', error: projectionError, spans: [] }, ...related],
    });
  }
}

/**
 * The route failure a Cause becomes: its first failure, projected once, with
 * every other failure of the run beside it. Its kind is the kind the Cause
 * gives it (`Effect.die` and a throw are defects, whatever status they are
 * answered with) unless the value in the error channel is not a declared
 * failure. A stage's own projected failure passes through. A Cause with no
 * failure is an interruption, which is not one.
 */
function routeFailure(
  cause: Cause.Cause<unknown>,
  project: WorkshopRouteProjection,
  mapCause: (cause: unknown) => unknown,
): WorkshopRouteFailure | undefined {
  const [first, ...rest] = distinctFailures(causeReport(cause));
  if (first === undefined) return undefined;
  const related = relatedFailures(rest);
  if (first.error instanceof WorkshopRouteFailure) {
    const { kind, outcome, cause: projected, spans } = first.error;
    if (related.length === 0) return first.error;
    return new WorkshopRouteFailure({ kind, outcome, cause: projected, spans, related: [...first.error.related, ...related] });
  }
  const error = mapCause(first.error);
  const kind = first.kind === 'failure' && isDeclaredRouteFailure(error) ? 'failure' : 'defect';
  return projectFailure({ kind, error, spans: first.spans }, related, project);
}

/** An interruption's Cause, typed as one that holds no failure. */
function interruptionOf(cause: Cause.Cause<unknown>): Cause.Cause<never> {
  return Cause.fromReasons(cause.reasons.filter(Cause.isInterruptReason));
}

/**
 * One stage of a route core. Its failure or defect, after the owner's own
 * mapping (such as a constraint violation to its domain error, which keeps the
 * original as `cause`), becomes the failure the area's projection answers,
 * keeping its kind: a declared failure stays in the error channel and a defect
 * stays a defect. The run's other failures go with it; an interruption stays
 * an interruption.
 */
function workshopRouteEffect<Result>(
  stage: Effect.Effect<Result, unknown>,
  project: WorkshopRouteProjection,
  mapCause: (cause: unknown) => unknown = (cause) => cause,
): Effect.Effect<Result, WorkshopRouteFailure> {
  return stage.pipe(Effect.catchCause((cause) => {
    const failure = routeFailure(cause, project, mapCause);
    if (failure === undefined) return Effect.failCause(interruptionOf(cause));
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
  /** Maps a failure to the area's response; usually its service-unavailable answer for a defect. */
  project: WorkshopRouteProjection;
  /** The reporter an area was given; the installed Workshop reporter by default. */
  reporter?: WorkshopHttpFailureReporter;
  runner?: EffectRunner;
}>;

/** Keeps the failure's spans, kind and related failures where the reporter reads them. */
function recordRouteFailure({ cause, kind, spans, related }: WorkshopRouteFailure): void {
  recordFailureSpans(cause, spans);
  recordFailureRun(cause, kind, related.map((failure) => failure.error));
  for (const failure of related) {
    recordFailureSpans(failure.error, failure.spans);
    recordFailureRun(failure.error, failure.kind);
  }
}

/**
 * The area's unavailable answer to a route whose work was interrupted. Nothing
 * failed, so nothing is reported, unless the projection itself breaks.
 */
function interruptedOutcome(project: WorkshopRouteProjection): WorkshopRouteFailure | Response {
  const interruption = new DOMException('The route was interrupted.', 'AbortError');
  const failure = projectFailure({ kind: 'defect', error: interruption, spans: [] }, [], project);
  return failure.related.length === 0 ? failure.outcome.response : failure;
}

/**
 * Runs a route core, or one stage of it that a route reports under its own
 * operation, and resolves with its result. A failure answers with its
 * projected outcome and is reported once under its original error, which
 * keeps its identity, its kind, the core's span names and the run's other
 * failures. An interruption is not a failure: it answers the area's
 * unavailable response and reports nothing. The run takes no signal: a client
 * that disconnects does not stop the route, as before.
 */
export function runWorkshopRoute<Result>(
  core: Effect.Effect<Result, WorkshopRouteFailure>,
  { request, subsystem, operation, project, reporter = reportWorkshopFailure, runner }: WorkshopRouteOptions,
): Promise<Result | Response> {
  const answered = core.pipe(Effect.catchCause((cause) => Effect.sync(() => {
    // A defect thrown outside a route step has no projection yet.
    const failure = routeFailure(cause, project, (error) => error) ?? interruptedOutcome(project);
    if (failure instanceof Response) return failure;
    recordRouteFailure(failure);
    return reportWorkshopHttpFailure(reporter, failure.cause, subsystem, operation, failure.outcome, request);
  })));
  return runPromise(answered, runner === undefined ? {} : { runner });
}

/**
 * The common route shape: one Effect that builds the response, named
 * `<owner>.<operation>` for traces and reports, its failures answered by the
 * area's projection. An access guard succeeds with `null` to let its route go
 * on.
 */
export function respondWorkshopRoute<Result extends Response | null>(
  owner: string,
  read: Effect.Effect<Result, unknown>,
  options: WorkshopRouteOptions,
): Promise<Result | Response> {
  const core = Effect.fn(`${owner}.${options.operation}`)(() => workshopRouteEffect(read, options.project));
  return runWorkshopRoute(core(), options);
}
