import 'server-only';

import { WorkshopAuthoringReadModelError, projectWorkshopAuthoringReadModelError } from '@/modules/authoring/server/read-model';
import { WorkshopIdentityError } from '@/modules/identity/domain/contracts';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import { z } from 'zod';

import {
  workshopAuthoringHttpError,
  workshopAuthoringHttpFailure,
} from './authoring-http';
import { hasNoQueryParameters, hasNoRequestBody } from './http';

export type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
export type DynamicParameters = Readonly<Record<string, string | readonly string[]>>;

export function preflightAuthoringRead(
  request: Request,
  environment: WorkshopEnvironment,
  allowQuery = false,
): Response | null {
  if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopAuthoringHttpError('NOT_FOUND', 404);
  }
  if (
    request.method !== 'GET'
    || !hasNoRequestBody(request)
    || (!allowQuery && !hasNoQueryParameters(request))
  ) {
    return workshopAuthoringHttpError('INVALID_REQUEST', 400);
  }
  return null;
}

export async function readAuthoringParameters<Parameters>(
  params: Promise<DynamicParameters>,
  schema: z.ZodType<Parameters>,
): Promise<Parameters | null> {
  try {
    const parsed = schema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function mapAuthoringReadError(error: unknown) {
  if (error instanceof WorkshopIdentityError) {
    if (error.code === 'AUTHENTICATION_REQUIRED') {
      return workshopAuthoringHttpFailure('AUTHENTICATION_REQUIRED', 401);
    }
    if (error.code === 'PROFILE_BANNED' || error.code === 'FORBIDDEN') {
      return workshopAuthoringHttpFailure('FORBIDDEN', 403);
    }
  }
  if (error instanceof WorkshopAuthoringReadModelError) {
    return {
      ...workshopAuthoringHttpFailure('SERVICE_UNAVAILABLE', 503),
      errorProjection: projectWorkshopAuthoringReadModelError(error),
    };
  }
  return workshopAuthoringHttpFailure('SERVICE_UNAVAILABLE', 503);
}

export function reportAuthoringReadError(
  error: unknown,
  operation: string,
  request: Request,
) {
  return mapAndReportWorkshopHttpFailure(
    error,
    'authoring',
    operation,
    mapAuthoringReadError,
    request,
  );
}
