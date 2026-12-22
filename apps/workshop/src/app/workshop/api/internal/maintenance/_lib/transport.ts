import 'server-only';

import { hasBearerSecret } from '@daoyuan/crypto/secret';

import { readWorkshopMaintenanceSecret } from '@/platform/maintenance';
import type { RuntimeEnvironment } from '@daoyuan/schema/runtime-environment';
import {
  isWorkshopZoneEnabled,
  resolveWorkshopRuntimeEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';
import { hasNoQueryParameters, hasNoRequestBody } from '@daoyuan/http/request-body';

type WorkshopMaintenanceEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopMaintenanceRequestAuthorization =
  | Readonly<{
    ok: true;
    executionEnvironment: RuntimeEnvironment;
  }>
  | Readonly<{
    ok: false;
    code: 'INVALID_REQUEST' | 'NOT_FOUND' | 'UNAUTHORIZED';
    status: 400 | 401 | 404;
  }>;

/** Preview holds no Production secret, and Production's differs from Preview's. */
function areMaintenanceSecretsIsolated(
  environment: WorkshopMaintenanceEnvironment,
  secret: string,
  executionEnvironment: RuntimeEnvironment,
): boolean {
  return executionEnvironment === 'preview'
    ? !environment.CRON_SECRET
    : secret !== environment.DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET;
}

export function authorizeWorkshopMaintenanceRequest(
  request: Request,
  environment: WorkshopMaintenanceEnvironment,
): WorkshopMaintenanceRequestAuthorization {
  let executionEnvironment: RuntimeEnvironment;
  try {
    executionEnvironment = resolveWorkshopRuntimeEnvironment(environment);
  } catch {
    return Object.freeze({ ok: false, code: 'NOT_FOUND', status: 404 });
  }
  const secret = readWorkshopMaintenanceSecret(environment, executionEnvironment);
  if (
    !isWorkshopZoneEnabled(environment)
    || secret === null
    || !areMaintenanceSecretsIsolated(environment, secret, executionEnvironment)
  ) {
    return Object.freeze({ ok: false, code: 'NOT_FOUND', status: 404 });
  }
  if (!hasBearerSecret(request, secret)) {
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
