import 'server-only';

import { hasBearerSecret } from '@daoyuan/crypto/secret';

import { readWorkshopMaintenanceSecret } from '@/platform/maintenance';
import { reportStandingFailure, WorkshopRouteConfigurationInvalid } from '@/platform/observability/standing-failure';
import { runtimeEnvironmentSchema, type RuntimeEnvironment } from '@daoyuan/schema/runtime-environment';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';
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

type MaintenanceConfiguration =
  | Readonly<{ kind: 'configured'; executionEnvironment: RuntimeEnvironment; secret: string }>
  | Readonly<{ kind: 'disabled' }>
  | Readonly<{ kind: 'invalid'; reason: 'environment_invalid' | 'secret_unavailable' | 'secret_shared' }>;

function readMaintenanceConfiguration(environment: WorkshopMaintenanceEnvironment): MaintenanceConfiguration {
  if (!isWorkshopZoneEnabled(environment)) return { kind: 'disabled' };
  const parsed = runtimeEnvironmentSchema.safeParse(environment.DAOYUAN_ENVIRONMENT);
  if (!parsed.success) return { kind: 'invalid', reason: 'environment_invalid' };
  const executionEnvironment = parsed.data;
  const secret = readWorkshopMaintenanceSecret(environment, executionEnvironment);
  if (secret === null) {
    // Local development runs without maintenance unless its secret is set.
    return executionEnvironment === 'development' ? { kind: 'disabled' } : { kind: 'invalid', reason: 'secret_unavailable' };
  }
  return areMaintenanceSecretsIsolated(environment, secret, executionEnvironment)
    ? { kind: 'configured', executionEnvironment, secret }
    : { kind: 'invalid', reason: 'secret_shared' };
}

/** An unusable configuration answers the same opaque 404 as a disabled zone, and is reported. */
export function authorizeWorkshopMaintenanceRequest(
  request: Request,
  environment: WorkshopMaintenanceEnvironment,
): WorkshopMaintenanceRequestAuthorization {
  const configuration = readMaintenanceConfiguration(environment);
  if (configuration.kind !== 'configured') {
    if (configuration.kind === 'invalid') {
      reportStandingFailure(new WorkshopRouteConfigurationInvalid({ reason: configuration.reason }), {
        boundary: 'maintenance', subsystem: 'registry', operation: 'authorize_maintenance_request', subject: 'maintenance',
      }, request);
    }
    return Object.freeze({ ok: false, code: 'NOT_FOUND', status: 404 });
  }
  if (!hasBearerSecret(request, configuration.secret)) {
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
    executionEnvironment: configuration.executionEnvironment,
  });
}
