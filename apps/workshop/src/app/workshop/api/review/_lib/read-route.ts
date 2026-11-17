import 'server-only';

import type { WorkshopFailureSubsystem } from '@daoyuan/workshop-observability/failure/contract';
import { rejectMissingWorkshopActor } from '@daoyuan/workshop-governance/identity/server/request-actor';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';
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

type DynamicParameters = Readonly<Record<string, string | string[]>>;

const environment: Readonly<Record<string, string | undefined>> = process.env;

/** Runs a Review read for the request's actor, or rejects a request without one. */
export async function readAsActor<Result>(
  request: Request,
  operation: Parameters<
    typeof workshopReadOnlyRequestIdentity.withReadOnlyActor<Result>
  >[1],
): Promise<Result> {
  const outcome = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
    request,
    operation,
    environment,
  );
  if (!outcome) return rejectMissingWorkshopActor(request, reviewActorDenials, environment);
  return outcome.result;
}

/** Applies the zone and route-parameter gates before any query validation. */
export async function readRoute<Input>(
  params: Promise<DynamicParameters>,
  schema: z.ZodType<Input>,
): Promise<Input | Response> {
  if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopReviewHttpError('NOT_FOUND');
  }
  const parameters = await readWorkshopRouteParameters(params, schema);
  return parameters ?? workshopReviewHttpError('NOT_FOUND');
}

/** Answers a Review read, reporting and projecting its failure in the Review error envelope. */
export async function respond(
  request: Request,
  operation: string,
  read: () => Promise<Response>,
  subsystem: WorkshopFailureSubsystem = 'review',
): Promise<Response> {
  try {
    return await read();
  } catch (error) {
    return mapAndReportWorkshopHttpFailure(
      error,
      subsystem,
      operation,
      projectWorkshopReviewHttpError,
      request,
    );
  }
}
