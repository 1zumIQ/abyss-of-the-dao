import 'server-only';

export type RedisRestConfig = {
  url: string;
  token: string;
};

export class RedisRestConfigError extends Error {
  constructor() {
    super('Redis REST runtime is unavailable');
    this.name = 'RedisRestConfigError';
  }
}

function readRedisRestUrl(value: string | undefined): string {
  const normalized = value?.trim();
  if (!normalized || normalized !== value) throw new RedisRestConfigError();
  try {
    const url = new URL(normalized);
    if (
      url.protocol !== 'https:'
      || url.username
      || url.password
      || url.search
      || url.hash
    ) throw new RedisRestConfigError();
    return url.toString().replace(/\/$/u, '');
  } catch (error) {
    if (error instanceof RedisRestConfigError) throw error;
    throw new RedisRestConfigError();
  }
}

export function readRedisRestConfig(
  env: Record<string, string | undefined> = process.env,
): RedisRestConfig {
  const token = env.KV_REST_API_TOKEN?.trim();
  if (!token || token !== env.KV_REST_API_TOKEN) throw new RedisRestConfigError();
  return {
    url: readRedisRestUrl(env.KV_REST_API_URL),
    token,
  };
}
