import 'server-only';

import {
  readWorkshopOperatorCredentialConfig,
  verifyWorkshopOperatorBearer,
} from '@daoyuan/workshop-governance/identity/server/operator-credential';

import {
  hasNoQueryParameters,
  hasNoRequestBody,
} from '@/app/workshop/api/_lib/http';
import {
  workshopMaintenanceExecutionEnvironmentSchema,
  type WorkshopMaintenanceExecutionEnvironment,
} from '@/platform/maintenance';
import {
  resolveWorkshopRuntimeEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';

type WorkshopOperatorEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopOperatorRequestAuthorization =
  | Readonly<{
    ok: true;
    executionEnvironment: WorkshopMaintenanceExecutionEnvironment;
    profileId: string;
  }>
  | Readonly<{
    ok: false;
    code: 'INVALID_REQUEST' | 'NOT_FOUND' | 'UNAUTHORIZED';
    status: 400 | 401 | 404;
  }>;

/**
 * Authenticates an operator machine request. The adapter is invisible (404)
 * unless the zone and a valid operator configuration are present; it reads
 * only the Bearer token, never cookies or session state.
 */
export function authorizeWorkshopOperatorRequest(
  request: Request,
  environment: WorkshopOperatorEnvironment,
  method: 'GET',
): WorkshopOperatorRequestAuthorization {
  let executionEnvironment: WorkshopMaintenanceExecutionEnvironment;
  try {
    executionEnvironment = workshopMaintenanceExecutionEnvironmentSchema.parse(
      resolveWorkshopRuntimeEnvironment(environment),
    );
  } catch {
    return Object.freeze({ ok: false, code: 'NOT_FOUND', status: 404 });
  }
  if (readWorkshopOperatorCredentialConfig(environment) === null) {
    return Object.freeze({ ok: false, code: 'NOT_FOUND', status: 404 });
  }
  const verification = verifyWorkshopOperatorBearer(request, environment);
  if (verification.kind !== 'verified') {
    return Object.freeze({ ok: false, code: 'UNAUTHORIZED', status: 401 });
  }
  if (
    request.method !== method
    || !hasNoQueryParameters(request)
    || !hasNoRequestBody(request)
  ) {
    return Object.freeze({ ok: false, code: 'INVALID_REQUEST', status: 400 });
  }
  return Object.freeze({
    ok: true,
    executionEnvironment,
    profileId: verification.profileId,
  });
}
