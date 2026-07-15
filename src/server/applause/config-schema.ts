import {
  decodeCanonicalBase64Secret,
  parseRuntimeEnvironment,
  type ConfigSchemaResult,
  type RuntimeEnvironment,
} from '../config-schema';

export type ApplauseEnvironment = RuntimeEnvironment;

export type ApplauseOwnedRuntimeConfig = {
  environment: ApplauseEnvironment;
  ipHmacSecret: Uint8Array;
};

export type ApplauseRuntimeEnvVariable = 'VERCEL_ENV' | 'APPLAUSE_IP_HMAC_SECRET';

export function parseApplauseRuntimeConfigSchema(
  env: Readonly<Record<string, string | undefined>>,
): ConfigSchemaResult<ApplauseOwnedRuntimeConfig, ApplauseRuntimeEnvVariable> {
  const invalidVariables: ApplauseRuntimeEnvVariable[] = [];
  const environment = parseRuntimeEnvironment(env.VERCEL_ENV);
  const ipHmacSecret = decodeCanonicalBase64Secret(env.APPLAUSE_IP_HMAC_SECRET, {
    minimumBytes: 32,
  });
  if (!environment) invalidVariables.push('VERCEL_ENV');
  if (!ipHmacSecret) invalidVariables.push('APPLAUSE_IP_HMAC_SECRET');
  return {
    config: environment && ipHmacSecret ? { environment, ipHmacSecret } : null,
    invalidVariables,
  };
}
