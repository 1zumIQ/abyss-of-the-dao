import 'server-only';

import { parseRedisRestConfigSchema, type RedisRestConfig } from '@/platform/redis';

export type { RedisRestConfig } from '@/platform/redis';

export class RedisRestConfigError extends Error {
  constructor() {
    super('Redis REST runtime is unavailable');
    this.name = 'RedisRestConfigError';
  }
}

export function readRedisRestConfig(
  env: Record<string, string | undefined> = process.env,
): RedisRestConfig {
  const config = parseRedisRestConfigSchema(env).config;
  if (!config) throw new RedisRestConfigError();
  return config;
}
