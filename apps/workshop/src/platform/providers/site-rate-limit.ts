import 'server-only';

import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { requireRedisRestConfig } from '@daoyuan/redis/config';
import { createUpstashSiteRateLimiter } from '@daoyuan/redis/server';
import { resolveWorkshopRuntimeEnvironment } from '@daoyuan/schema/workshop-runtime-environment';

export function admitWorkshopSiteRequest(
  subject: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  /** Runs the Redis attempt deadlines; tests pass a runner with a virtual clock. */
  { runner }: { runner?: EffectRunner } = {},
) {
  return createUpstashSiteRateLimiter({
    ...requireRedisRestConfig(environment),
    environment: resolveWorkshopRuntimeEnvironment(environment),
    ...(runner === undefined ? {} : { runner }),
  })(subject);
}
