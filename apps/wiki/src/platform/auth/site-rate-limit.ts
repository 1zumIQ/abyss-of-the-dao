import 'server-only';

import { readRedisRestConfig } from '@/platform/redis/server';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import { createUpstashSiteRateLimiter } from '@daoyuan/redis/server';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

export function admitWikiSiteRequest(
  subject: string,
  environment: AuthEnvironment,
) {
  return runPromise(portStep(() => {
    const admit = createUpstashSiteRateLimiter({
      ...readRedisRestConfig(),
      environment,
    });
    return admit(subject);
  }));
}
