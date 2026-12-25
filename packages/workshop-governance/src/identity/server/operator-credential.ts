import 'server-only';

import { hasBearerSecret } from '@daoyuan/crypto/secret';
import { decodeCanonicalBase64Url } from '@daoyuan/schema/base64';
import { workshopProfileIdSchema } from '@daoyuan/workshop-governance/identity/domain';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';
import * as z from 'zod';

type WorkshopOperatorEnvironment = Readonly<Record<string, string | undefined>>;

const WORKSHOP_OPERATOR_TOKEN_MAX_LENGTH = 256;

/** At least 32 random bytes in canonical Base64URL; the CLI accepts any such token. */
const workshopOperatorTokenSchema = z.string()
  .max(WORKSHOP_OPERATOR_TOKEN_MAX_LENGTH)
  .refine((value) => (decodeCanonicalBase64Url(value)?.length ?? 0) >= 32);

const workshopOperatorConfigSchema = z.object({
  DAOYUAN_WORKSHOP_OPERATOR_TOKEN: workshopOperatorTokenSchema,
  DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: workshopProfileIdSchema,
});

/**
 * The operator credential is `disabled` while the Workshop zone is off or both
 * of its variables are unset. Any other configuration that is not usable is
 * `invalid`: it keeps the credential off, and `reason` says what to fix.
 */
export type WorkshopOperatorCredentialConfig =
  | Readonly<{ kind: 'disabled' }>
  | Readonly<{ kind: 'invalid'; reason: 'credential_incomplete' | 'credential_malformed' | 'secret_shared' }>
  | Readonly<{ kind: 'configured'; token: string; profileId: string }>;

// Machine secrets of other routes. An operator token equal to one of them
// would let that route's caller act as the operator.
const OTHER_MACHINE_SECRET_VARIABLES = Object.freeze([
  'CRON_SECRET',
  'DAOYUAN_PRODUCTION_READINESS_SECRET',
  'DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET',
] as const);

export function readWorkshopOperatorCredentialConfig(
  environment: WorkshopOperatorEnvironment,
): WorkshopOperatorCredentialConfig {
  const variables = [environment.DAOYUAN_WORKSHOP_OPERATOR_TOKEN, environment.DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID];
  if (!isWorkshopZoneEnabled(environment) || !variables.some(Boolean)) return { kind: 'disabled' };
  if (!variables.every(Boolean)) return { kind: 'invalid', reason: 'credential_incomplete' };
  const parsed = workshopOperatorConfigSchema.safeParse(environment);
  if (!parsed.success) return { kind: 'invalid', reason: 'credential_malformed' };
  const token = parsed.data.DAOYUAN_WORKSHOP_OPERATOR_TOKEN;
  if (OTHER_MACHINE_SECRET_VARIABLES.some((name) => environment[name] === token)) {
    return { kind: 'invalid', reason: 'secret_shared' };
  }
  return Object.freeze({
    kind: 'configured',
    token,
    profileId: parsed.data.DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID,
  });
}

/**
 * How a request relates to the operator credential:
 * - `absent`: it presents no Bearer credential (no Authorization header, or
 *   another scheme such as DPoP), or the operator credential is not configured;
 * - `rejected`: it presents a Bearer credential that is not the operator token;
 * - `verified`: it presents exactly the operator token. The token then acts as
 *   the configured Profile, whose current status and roles each consumer must
 *   still authorize.
 */
export type WorkshopOperatorBearerVerification =
  | Readonly<{ kind: 'absent' }>
  | Readonly<{ kind: 'rejected' }>
  | Readonly<{ kind: 'verified'; profileId: string }>;

const ABSENT: WorkshopOperatorBearerVerification = Object.freeze({ kind: 'absent' });
const REJECTED: WorkshopOperatorBearerVerification = Object.freeze({ kind: 'rejected' });

// RFC 9110 auth schemes are case-insensitive; any Bearer spelling is a claim
// to be the operator, while other schemes belong to their own verifiers.
const BEARER_SCHEME = /^bearer(?:\s|$)/iu;

/** The operator's identity in every site quota; consumer subjects cannot collide with it. */
export function workshopOperatorConsumerIdentity(profileId: string): string {
  return `workshop-operator:${profileId}`;
}

/** Verifies the operator Bearer token of a request. It never reads cookies. */
export function verifyWorkshopOperatorBearer(
  request: Request,
  environment: WorkshopOperatorEnvironment,
): WorkshopOperatorBearerVerification {
  const authorization = request.headers.get('authorization');
  if (authorization === null || !BEARER_SCHEME.test(authorization)) return ABSENT;
  const config = readWorkshopOperatorCredentialConfig(environment);
  if (config.kind !== 'configured') return ABSENT;
  if (!hasBearerSecret(request, config.token, WORKSHOP_OPERATOR_TOKEN_MAX_LENGTH)) {
    return REJECTED;
  }
  return Object.freeze({ kind: 'verified', profileId: config.profileId });
}
