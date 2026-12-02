import 'server-only';

import { requireRedisRestConfig } from '@daoyuan/redis/config';
import { createUpstashSiteRateLimiter } from '@daoyuan/redis/server';
import { resolveWorkshopRuntimeEnvironment } from '@daoyuan/schema/workshop-runtime-environment';

export function admitWorkshopSiteRequest(
  subject: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  return createUpstashSiteRateLimiter({
    ...requireRedisRestConfig(environment),
    environment: resolveWorkshopRuntimeEnvironment(environment),
  })(subject);
}
