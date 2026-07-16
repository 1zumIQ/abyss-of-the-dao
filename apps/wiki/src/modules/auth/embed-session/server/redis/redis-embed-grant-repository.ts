import 'server-only';

import {
  createUpstashRedisStore,
  readRedisRestConfig,
  type RedisStringStore,
} from '@/platform/redis/server';
import type { AuthEnvironment } from '@/modules/auth/session/server';
import type { EmbedGrantRepository } from '../embed-grant-repository';

const EMBED_GRANT_REDIS_DEADLINE_MS = 2_000;

export type RedisEmbedGrantRepositoryConfig = Readonly<{
  environment: AuthEnvironment;
}>;

export class RedisEmbedGrantRepository implements EmbedGrantRepository {
  constructor(
    private readonly store: RedisStringStore,
    private readonly config: RedisEmbedGrantRepositoryConfig,
  ) {}

  storeOneTimeGrant(grant: string, sessionToken: string, ttlSeconds: number): Promise<boolean> {
    return this.store.setIfAbsentWithExpiry(
      this.grantKey(grant),
      sessionToken,
      { seconds: ttlSeconds },
    );
  }

  consumeOneTimeGrant(grant: string): Promise<unknown> {
    return this.store.getAndDelete(this.grantKey(grant));
  }

  private grantKey(grant: string): string {
    return `daoyuan:auth:${this.config.environment}:embed-grant:v1:${grant}`;
  }
}

export function createRuntimeEmbedGrantRepository(
  environment: AuthEnvironment,
  env: Record<string, string | undefined> = process.env,
): EmbedGrantRepository {
  const redis = readRedisRestConfig(env);
  const store = createUpstashRedisStore({
    ...redis,
    operationDeadlineMs: EMBED_GRANT_REDIS_DEADLINE_MS,
    retry: { retries: 0 },
    enableAutoPipelining: false,
    enableTelemetry: false,
  });
  return new RedisEmbedGrantRepository(store, { environment });
}
