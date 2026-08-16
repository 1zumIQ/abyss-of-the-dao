import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';

import { z } from 'zod';

import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  hasNoRequestBody,
} from '@/app/workshop/api/_lib/http';

import {
  workshopMaintenanceExecutionEnvironmentSchema,
  workshopMaintenanceSecretSchema,
  type WorkshopMaintenanceExecutionEnvironment,
} from '@/platform/maintenance';
import {
  resolveWorkshopRuntimeEnvironment,
} from '#workshop/provider/runtime-environment';

type WorkshopMaintenanceEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopMaintenanceRequestAuthorization =
  | Readonly<{
    ok: true;
    executionEnvironment: WorkshopMaintenanceExecutionEnvironment;
  }>
  | Readonly<{
    ok: false;
    code: 'INVALID_REQUEST' | 'NOT_FOUND' | 'UNAUTHORIZED';
    status: 400 | 401 | 404;
  }>;

function digestSecret(secret: string): Buffer {
  return createHash('sha256').update(secret, 'utf8').digest();
}

function hasValidBearerSecret(request: Request, expectedSecret: string): boolean {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return false;
  const candidate = authorization.slice('Bearer '.length);
  if (candidate.length === 0 || candidate.length > 256) return false;
  return timingSafeEqual(digestSecret(candidate), digestSecret(expectedSecret));
}

function hasDistinctMaintenanceSecrets(
  environment: WorkshopMaintenanceEnvironment,
  expectedSecret: string,
  executionEnvironment: WorkshopMaintenanceExecutionEnvironment,
): boolean {
  const otherSecrets = [
    ...(executionEnvironment === 'preview'
      ? [environment.CRON_SECRET]
      : [environment.DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET]),
    environment.DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET,
  ].filter((value): value is string => Boolean(value));
  const configuredSecrets = [expectedSecret, ...otherSecrets];
  return new Set(configuredSecrets).size === configuredSecrets.length;
}

function hasValidMaintenanceSecretScope(
  environment: WorkshopMaintenanceEnvironment,
  executionEnvironment: WorkshopMaintenanceExecutionEnvironment,
): boolean {
  if (executionEnvironment !== 'preview') return true;
  return !environment.CRON_SECRET
    && !environment.DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET;
}

export function authorizeWorkshopMaintenanceRequest(
  request: Request,
  environment: WorkshopMaintenanceEnvironment,
): WorkshopMaintenanceRequestAuthorization {
  let executionEnvironment: WorkshopMaintenanceExecutionEnvironment;
  try {
    executionEnvironment = workshopMaintenanceExecutionEnvironmentSchema.parse(
      resolveWorkshopRuntimeEnvironment(environment),
    );
  } catch {
    return Object.freeze({ ok: false, code: 'NOT_FOUND', status: 404 });
  }
  const secret = executionEnvironment === 'preview'
    ? workshopMaintenanceSecretSchema.safeParse(
      environment.DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET,
    )
    : workshopMaintenanceSecretSchema.safeParse(environment.CRON_SECRET);
  if (
    environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true'
    || !secret.success
    || !hasDistinctMaintenanceSecrets(
      environment,
      secret.data,
      executionEnvironment,
    )
    || !hasValidMaintenanceSecretScope(environment, executionEnvironment)
  ) {
    return Object.freeze({ ok: false, code: 'NOT_FOUND', status: 404 });
  }
  if (!hasValidBearerSecret(request, secret.data)) {
    return Object.freeze({ ok: false, code: 'UNAUTHORIZED', status: 401 });
  }
  if (
    request.method !== 'GET'
    || !hasNoQueryParameters(request)
    || !hasNoRequestBody(request)
  ) {
    return Object.freeze({ ok: false, code: 'INVALID_REQUEST', status: 400 });
  }
  return Object.freeze({
    ok: true,
    executionEnvironment,
  });
}

export function createPrivateWorkshopMaintenanceJsonResponse<Output>(
  schema: z.ZodType<Output>,
  value: unknown,
  status?: number,
): Response {
  return Response.json(schema.parse(value), {
    ...(status === undefined ? {} : { status }),
    headers: WORKSHOP_API_NO_STORE_HEADERS,
  });
}

export function createRetiredWorkshopMaintenanceHandler(
  environment: WorkshopMaintenanceEnvironment,
): (request: Request) => Promise<Response> {
  return async function retiredWorkshopMaintenanceHandler(request) {
    const authorization = authorizeWorkshopMaintenanceRequest(
      request,
      environment,
    );
    return new Response(null, {
      status: authorization.ok ? 410 : authorization.status,
      headers: WORKSHOP_API_NO_STORE_HEADERS,
    });
  };
}
