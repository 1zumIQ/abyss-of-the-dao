import 'server-only';

import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import {
  createUpstashRedisStore,
  readRedisRestConfig,
  type RedisStringStore,
} from '@/platform/redis/server';
import type { AuthEnvironment } from '@/modules/auth/session/server';
import type { EmbedGrantRepository } from '../embed-grant-repository';

const EMBED_GRANT_REDIS_DEADLINE_MS = 2_000;
export const EMBED_GRANT_SCHEMA_VERSION = 1 as const;

const embedGrantDataSchema = z.object({
  sessionToken: z.string().min(1).max(4096),
});
const embedGrantCodec = createVersionedEnvelopeCodec({
  schemaVersion: EMBED_GRANT_SCHEMA_VERSION,
  dataSchema: embedGrantDataSchema,
  persistedSchema: z.union([
    z.string().min(1).max(4096).transform((sessionToken) => ({
      schemaVersion: 0 as const,
      data: { sessionToken },
    })),
    createEnvelopeSchema(EMBED_GRANT_SCHEMA_VERSION, embedGrantDataSchema),
  ]),
  migrate: (persisted) => persisted.data,
});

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
      embedGrantCodec.encode({ sessionToken }),
      { seconds: ttlSeconds },
    );
  }

  async consumeOneTimeGrant(grant: string): Promise<string | null> {
    const parsed = embedGrantCodec.safeDecode(
      await this.store.getAndDelete(this.grantKey(grant)),
    );
    return parsed.success ? parsed.data.data.sessionToken : null;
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
