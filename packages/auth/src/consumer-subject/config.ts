import { decodeCanonicalBase64 } from '@daoyuan/schema/base64';
import {
  resolveRuntimeEnvironment,
  type RuntimeEnvironment,
  type RuntimeEnvironmentVariable,
} from '@daoyuan/schema/runtime-environment';

import type { ConfigSchemaResult } from '@daoyuan/auth/session/config';

/** At least 32 random bytes in canonical padded Base64. */
function decodeHmacSecret(value: string | undefined): Uint8Array | null {
  const secret = value === undefined ? null : decodeCanonicalBase64(value);
  return secret !== null && secret.length >= 32 ? secret : null;
}

/** Key for the shared pseudonymous consumer subject. */
export type ConsumerSubjectRuntimeConfig = {
  environment: RuntimeEnvironment;
  hmacSecret: Uint8Array;
};

export type ConsumerSubjectRuntimeEnvVariable =
  | RuntimeEnvironmentVariable
  | 'CONSUMER_SUBJECT_HMAC_SECRET';

export function parseConsumerSubjectRuntimeConfigSchema(
  env: Readonly<Record<string, string | undefined>>,
): ConfigSchemaResult<ConsumerSubjectRuntimeConfig, ConsumerSubjectRuntimeEnvVariable> {
  const resolvedEnvironment = resolveRuntimeEnvironment(env);
  const invalidVariables: ConsumerSubjectRuntimeEnvVariable[] = [
    ...resolvedEnvironment.invalidVariables,
  ];
  const hmacSecret = decodeHmacSecret(env.CONSUMER_SUBJECT_HMAC_SECRET);
  if (!hmacSecret) invalidVariables.push('CONSUMER_SUBJECT_HMAC_SECRET');
  return {
    config: resolvedEnvironment.environment && hmacSecret
      ? { environment: resolvedEnvironment.environment, hmacSecret }
      : null,
    invalidVariables,
  };
}
