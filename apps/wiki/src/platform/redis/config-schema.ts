export type RedisRestConfig = {
  url: string;
  token: string;
};

export type RedisRuntimeEnvVariable = 'KV_REST_API_URL' | 'KV_REST_API_TOKEN';

export type RedisRestConfigSchemaResult = {
  config: RedisRestConfig | null;
  invalidVariables: RedisRuntimeEnvVariable[];
};

function parseRedisRestUrl(value: string | undefined): string | null {
  const normalized = value?.trim();
  if (!normalized || normalized !== value) return null;
  try {
    const url = new URL(normalized);
    if (
      url.protocol !== 'https:'
      || url.username
      || url.password
      || url.search
      || url.hash
    ) return null;
    return url.toString().replace(/\/$/u, '');
  } catch {
    return null;
  }
}

export function parseRedisRestConfigSchema(
  env: Readonly<Record<string, string | undefined>>,
): RedisRestConfigSchemaResult {
  const invalidVariables: RedisRuntimeEnvVariable[] = [];
  const url = parseRedisRestUrl(env.KV_REST_API_URL);
  const token = env.KV_REST_API_TOKEN?.trim();
  if (!url) invalidVariables.push('KV_REST_API_URL');
  if (!token || token !== env.KV_REST_API_TOKEN) invalidVariables.push('KV_REST_API_TOKEN');
  return {
    config: url && token && invalidVariables.length === 0 ? { url, token } : null,
    invalidVariables,
  };
}
