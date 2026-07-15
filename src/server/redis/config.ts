import 'server-only';

import { parseRedisRestConfigSchema, type RedisRestConfig } from './config-schema';

export type { RedisRestConfig } from './config-schema';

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
