import 'server-only';

import { hasBearerSecret } from '@daoyuan/crypto/secret';
import { workshopProfileIdSchema } from '@daoyuan/workshop-governance/identity/domain/contracts';
import { z } from 'zod';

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
} from '#workshop/provider/runtime-environment';

type WorkshopOperatorEnvironment = Readonly<Record<string, string | undefined>>;

const WORKSHOP_OPERATOR_TOKEN_MAX_LENGTH = 256;

/** At least 32 random bytes in canonical Base64URL; the CLI accepts any such token. */
const workshopOperatorTokenSchema = z.base64url()
  .min(43)
  .max(WORKSHOP_OPERATOR_TOKEN_MAX_LENGTH);

const workshopOperatorConfigSchema = z.object({
  DAOYUAN_WORKSHOP_OPERATOR_TOKEN: workshopOperatorTokenSchema,
  DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: workshopProfileIdSchema,
});

export type WorkshopOperatorConfig = Readonly<{
  token: string;
  profileId: string;
}>;

// Machine secrets of other routes. An operator token equal to one of them
// would let that route's caller act as the operator.
const OTHER_MACHINE_SECRET_VARIABLES = Object.freeze([
  'CRON_SECRET',
  'DAOYUAN_PRODUCTION_READINESS_SECRET',
  'DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET',
] as const);

/** The operator configuration, or null when the operator adapter is disabled or invalid. */
export function readWorkshopOperatorConfig(
  environment: WorkshopOperatorEnvironment,
): WorkshopOperatorConfig | null {
  const parsed = workshopOperatorConfigSchema.safeParse(environment);
  if (!parsed.success) return null;
  const token = parsed.data.DAOYUAN_WORKSHOP_OPERATOR_TOKEN;
  if (OTHER_MACHINE_SECRET_VARIABLES.some((name) => environment[name] === token)) {
    return null;
  }
  return Object.freeze({
    token,
    profileId: parsed.data.DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID,
  });
}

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
  const config = readWorkshopOperatorConfig(environment);
  if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true' || config === null) {
    return Object.freeze({ ok: false, code: 'NOT_FOUND', status: 404 });
  }
  if (!hasBearerSecret(request, config.token, WORKSHOP_OPERATOR_TOKEN_MAX_LENGTH)) {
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
    profileId: config.profileId,
  });
}
