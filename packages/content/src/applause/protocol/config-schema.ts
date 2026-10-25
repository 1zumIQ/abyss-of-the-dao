import {
  resolveRuntimeEnvironment,
  type RuntimeEnvironment,
  type RuntimeEnvironmentVariable,
} from '@daoyuan/schema/runtime-environment';

export type ConfigSchemaResult<TConfig, TVariable extends string> = Readonly<{
  config: TConfig | null;
  invalidVariables: readonly TVariable[];
}>;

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

export type ApplauseEnvironment = RuntimeEnvironment;

export type ApplauseOwnedRuntimeConfig = {
  environment: ApplauseEnvironment;
  ipHmacSecret: Uint8Array;
};

export type ApplauseRuntimeEnvVariable =
  | RuntimeEnvironmentVariable
  | 'APPLAUSE_IP_HMAC_SECRET';

export function parseApplauseRuntimeConfigSchema(
  env: Readonly<Record<string, string | undefined>>,
): ConfigSchemaResult<ApplauseOwnedRuntimeConfig, ApplauseRuntimeEnvVariable> {
  const resolvedEnvironment = resolveRuntimeEnvironment(env);
  const invalidVariables: ApplauseRuntimeEnvVariable[] = [
    ...resolvedEnvironment.invalidVariables,
  ];
  const ipHmacSecret = decodeCanonicalBase64Secret(env.APPLAUSE_IP_HMAC_SECRET, {
    minimumBytes: 32,
  });
  if (!ipHmacSecret) invalidVariables.push('APPLAUSE_IP_HMAC_SECRET');
  return {
    config: resolvedEnvironment.environment && ipHmacSecret
      ? { environment: resolvedEnvironment.environment, ipHmacSecret }
      : null,
    invalidVariables,
  };
}
