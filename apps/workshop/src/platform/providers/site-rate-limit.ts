import 'server-only';

import { createUpstashSiteRateLimiter } from '@daoyuan/redis/server';
import { resolveWorkshopRuntimeEnvironment } from '@daoyuan/schema/workshop-runtime-environment';

import { readWorkshopRedisConfig } from './redis';

export function admitWorkshopSiteRequest(
  subject: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  return createUpstashSiteRateLimiter({
    ...readWorkshopRedisConfig(environment),
    environment: resolveWorkshopRuntimeEnvironment(environment),
  })(subject);
}
