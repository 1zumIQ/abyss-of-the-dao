import {
  resolveRuntimeEnvironment,
  type RuntimeEnvironment,
  type RuntimeEnvironmentVariable,
} from '@daoyuan/schema/runtime-environment';

import type { ConfigSchemaResult } from '@daoyuan/auth/session/config';

function decodeCanonicalBase64Secret(
  value: string | undefined,
  options: Readonly<{ minimumBytes: number; exactBytes?: number }>,
): Uint8Array | null {
  if (!value || value.trim() !== value || value.length % 4 !== 0) return null;
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value)) {
    return null;
  }
  let binary: string;
  try {
    binary = atob(value);
  } catch {
    return null;
  }
  const decoded = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const canonical = btoa(String.fromCharCode(...decoded));
  if (
    decoded.length < options.minimumBytes
    || (options.exactBytes !== undefined && decoded.length !== options.exactBytes)
    || canonical !== value
  ) return null;
  return decoded;
}

/**
 * Key for the shared pseudonymous consumer subject. It keeps its historical
 * `APPLAUSE_IP_HMAC_SECRET` name; Wiki Applause also uses it to pseudonymize
 * source addresses.
 */
export type ConsumerSubjectRuntimeConfig = {
  environment: RuntimeEnvironment;
  hmacSecret: Uint8Array;
};

export type ConsumerSubjectRuntimeEnvVariable =
  | RuntimeEnvironmentVariable
  | 'APPLAUSE_IP_HMAC_SECRET';

export function parseConsumerSubjectRuntimeConfigSchema(
  env: Readonly<Record<string, string | undefined>>,
): ConfigSchemaResult<ConsumerSubjectRuntimeConfig, ConsumerSubjectRuntimeEnvVariable> {
  const resolvedEnvironment = resolveRuntimeEnvironment(env);
  const invalidVariables: ConsumerSubjectRuntimeEnvVariable[] = [
    ...resolvedEnvironment.invalidVariables,
  ];
  const hmacSecret = decodeCanonicalBase64Secret(env.APPLAUSE_IP_HMAC_SECRET, {
    minimumBytes: 32,
  });
  if (!hmacSecret) invalidVariables.push('APPLAUSE_IP_HMAC_SECRET');
  return {
    config: resolvedEnvironment.environment && hmacSecret
      ? { environment: resolvedEnvironment.environment, hmacSecret }
      : null,
    invalidVariables,
  };
}
