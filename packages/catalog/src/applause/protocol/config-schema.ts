export type RuntimeEnvironment = 'production' | 'preview' | 'development';

export type ConfigSchemaResult<TConfig, TVariable extends string> = Readonly<{
  config: TConfig | null;
  invalidVariables: readonly TVariable[];
}>;

function parseRuntimeEnvironment(value: string | undefined): RuntimeEnvironment | null {
  return value === 'production' || value === 'preview' || value === 'development'
    ? value
    : null;
}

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
