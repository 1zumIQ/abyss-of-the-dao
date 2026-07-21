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
  type WorkshopMaintenanceExecutionEnvironment,
} from './contracts';

export const workshopMaintenanceSecretSchema = z.string()
  .min(16)
  .max(256)
  .regex(/^[A-Za-z0-9_-]+$/u)
  .refine((value) => Buffer.from(value, 'base64url').toString('base64url') === value);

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

export type WorkshopMaintenanceTargetExecution<Execution> = Readonly<{
  local: Execution;
  relayedPreview: Execution | null;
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
): boolean {
  const otherSecrets = [
    ...(environment.VERCEL_ENV === 'preview'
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
  const executionEnvironment = workshopMaintenanceExecutionEnvironmentSchema.safeParse(
    environment.VERCEL_ENV,
  );
  const secret = executionEnvironment.success && executionEnvironment.data === 'preview'
    ? workshopMaintenanceSecretSchema.safeParse(
      environment.DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET,
    )
    : workshopMaintenanceSecretSchema.safeParse(environment.CRON_SECRET);
  if (
    environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true'
    || !executionEnvironment.success
    || !secret.success
    || !hasDistinctMaintenanceSecrets(environment, secret.data)
    || !hasValidMaintenanceSecretScope(environment, executionEnvironment.data)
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
    executionEnvironment: executionEnvironment.data,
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

export async function runWorkshopMaintenanceTargets<Execution>(
  executionEnvironment: WorkshopMaintenanceExecutionEnvironment,
  runLocal: () => Promise<Execution>,
  relayPreview: () => Promise<Execution>,
): Promise<WorkshopMaintenanceTargetExecution<Execution>> {
  if (executionEnvironment !== 'production') {
    return Object.freeze({
      local: await runLocal(),
      relayedPreview: null,
    });
  }
  const [localResult, relayResult] = await Promise.allSettled([
    Promise.resolve().then(runLocal),
    Promise.resolve().then(relayPreview),
  ]);
  if (localResult.status === 'rejected' || relayResult.status === 'rejected') {
    throw new Error('Workshop maintenance targets did not complete');
  }
  return Object.freeze({
    local: localResult.value,
    relayedPreview: relayResult.value,
  });
}
