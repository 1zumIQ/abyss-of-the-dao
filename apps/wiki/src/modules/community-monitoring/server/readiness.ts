import 'server-only';

import { readApplauseRuntimeConfig } from '@/modules/catalog/applause/server';
import {
  probeUpstashRedisReadiness,
  readRedisRestConfig,
} from '@/platform/redis/server';

const REDIS_READINESS_DEADLINE_MS = 2_000;

export async function probeWikiCommunityReadiness(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  readApplauseRuntimeConfig(environment);
  await probeUpstashRedisReadiness({
    ...readRedisRestConfig(environment),
    operationDeadlineMs: REDIS_READINESS_DEADLINE_MS,
    retry: { retries: 0 },
    enableAutoPipelining: false,
    enableTelemetry: false,
  });
}
