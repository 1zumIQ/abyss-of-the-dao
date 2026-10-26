import 'server-only';

import { requireRedisRestConfig, type RedisRestConfig } from '@daoyuan/redis/config';

export function readRedisRestConfig(
  env: Record<string, string | undefined> = process.env,
): RedisRestConfig {
  return requireRedisRestConfig(env);
}
