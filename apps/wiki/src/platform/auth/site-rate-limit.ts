import 'server-only';

import { readRedisRestConfig } from '@/platform/redis/server';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import { createUpstashSiteRateLimiter } from '@daoyuan/redis/server';

export async function admitWikiSiteRequest(
  subject: string,
  environment: AuthEnvironment,
) {
  const admit = createUpstashSiteRateLimiter({
    ...readRedisRestConfig(),
    environment,
    failurePhasePrefix: 'wiki.redis',
  });
  return admit(subject);
}
