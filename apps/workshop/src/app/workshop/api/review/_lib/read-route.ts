import 'server-only';

import type { WorkshopFailureSubsystem } from '@daoyuan/workshop-observability/failure/contract';
import { rejectMissingWorkshopActor } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { z } from 'zod';
import {
  workshopReadOnlyRequestIdentity,
} from '@/app/workshop/_lib/read-only-request-identity';
import { readWorkshopRouteParameters } from '@/app/workshop/api/_lib/http';

import {
  projectWorkshopReviewHttpError,
  reviewActorDenials,
  workshopReviewHttpError,
} from './http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

type DynamicParameters = Readonly<Record<string, string | string[]>>;

const environment: Readonly<Record<string, string | undefined>> = process.env;

/** Runs a Review read for the request's actor, or rejects a request without one. */
export function readAsActor<Result>(
  request: Request,
  operation: Parameters<
    typeof workshopReadOnlyRequestIdentity.withReadOnlyActor<Result>
  >[1],
  denials: Parameters<typeof rejectMissingWorkshopActor>[1] = reviewActorDenials,
): Promise<Result> {
  return runPromise(Effect.gen(function* () {
    const outcome = yield* portStep(() => workshopReadOnlyRequestIdentity.withReadOnlyActor(
      request,
      operation,
      environment,
    ));
    if (!outcome) return yield* portStep(() => rejectMissingWorkshopActor(request, denials, environment));
    return outcome.result;
  }));
}

/** Applies the zone and route-parameter gates before any query validation. */
export function readRoute<Input>(
  params: Promise<DynamicParameters>,
  schema: z.ZodType<Input>,
): Promise<Input | Response> {
  return runPromise(Effect.gen(function* () {
    if (!isWorkshopZoneEnabled(environment)) {
      return workshopReviewHttpError('NOT_FOUND');
    }
    const parameters = yield* readWorkshopRouteParameters(params, schema);
    return parameters ?? workshopReviewHttpError('NOT_FOUND');
  }));
}

/** Answers a Review read, reporting and projecting its failure in the Review error envelope. */
export function respond(
  request: Request,
  operation: string,
  read: () => Promise<Response>,
  subsystem: WorkshopFailureSubsystem = 'review',
): Promise<Response> {
  return runPromise(portStep(() => respondWorkshopRoute(subsystem, portStep(read), {
      request,
      subsystem: subsystem,
      operation,
      project: projectWorkshopReviewHttpError,
    })));
}
