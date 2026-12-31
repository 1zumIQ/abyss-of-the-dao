import 'server-only';

import {
  readWorkshopOperatorCredentialConfig,
  verifyWorkshopOperatorBearer,
} from '@daoyuan/workshop-governance/identity/server/operator-credential';

import { runtimeEnvironmentSchema, type RuntimeEnvironment } from '@daoyuan/schema/runtime-environment';
import { hasNoQueryParameters, hasNoRequestBody } from '@daoyuan/http/request-body';

import { reportStandingFailure, WorkshopRouteConfigurationInvalid } from '@/platform/observability/standing-failure';

type WorkshopOperatorEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopOperatorRequestAuthorization =
  | Readonly<{
    ok: true;
    executionEnvironment: RuntimeEnvironment;
    profileId: string;
  }>
  | Readonly<{
    ok: false;
    code: 'INVALID_REQUEST' | 'NOT_FOUND' | 'UNAUTHORIZED';
    status: 400 | 401 | 404;
  }>;

/**
 * Authenticates an operator machine request. The adapter is invisible (404)
 * unless the zone and a valid operator configuration are present, and a
 * configuration that is present but unusable is reported; it reads only the
 * Bearer token, never cookies or session state.
 */
export function authorizeWorkshopOperatorRequest(
  request: Request,
  environment: WorkshopOperatorEnvironment,
  method: 'GET',
): WorkshopOperatorRequestAuthorization {
  const credential = readWorkshopOperatorCredentialConfig(environment);
  const executionEnvironment = runtimeEnvironmentSchema.safeParse(environment.DAOYUAN_ENVIRONMENT);
  if (credential.kind !== 'configured' || !executionEnvironment.success) {
    if (credential.kind !== 'disabled') {
      reportStandingFailure(new WorkshopRouteConfigurationInvalid({
        reason: credential.kind === 'invalid' ? credential.reason : 'environment_invalid',
      }), {
        boundary: 'http', subsystem: 'identity', operation: 'authorize_operator_request', subject: 'operator',
      }, request);
    }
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
    executionEnvironment: executionEnvironment.data,
    profileId: verification.profileId,
  });
}
