import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import type { RedisStringStore } from '@daoyuan/redis/server';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import { sessionTokenSchema } from '@daoyuan/auth/session/server';
import type { EmbedGrantRepository } from '../embed-grant-repository';

const EMBED_GRANT_REDIS_DEADLINE_MS = 2_000;
const EMBED_GRANT_SCHEMA_VERSION = 1 as const;

const embedGrantDataSchema = z.object({
  sessionToken: sessionTokenSchema,
});
const embedGrantCodec = createVersionedEnvelopeCodec({
  schemaVersion: EMBED_GRANT_SCHEMA_VERSION,
  dataSchema: embedGrantDataSchema,
  persistedSchema: z.union([
    createEnvelopeSchema(EMBED_GRANT_SCHEMA_VERSION, embedGrantDataSchema),
    sessionTokenSchema.transform((sessionToken) => ({
      schemaVersion: 0 as const,
      data: { sessionToken },
    })),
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

  consumeOneTimeGrant(grant: string): Promise<string | null> {
    return runPromise(portStep(() => this.store.getAndDelete(this.grantKey(grant))).pipe(Effect.map((value) => {
      const parsed = embedGrantCodec.safeDecode(value);
      return parsed.success ? parsed.data.data.sessionToken : null;
    })));
  }

  private grantKey(grant: string): string {
    return `daoyuan:auth:${this.config.environment}:embed-grant:v1:${grant}`;
  }
}

/** The repository over a store the deployment opens with this repository's operation deadline. */
export function createEmbedGrantRepository(
  environment: AuthEnvironment,
  openStore: (operationDeadlineMs: number) => RedisStringStore,
): EmbedGrantRepository {
  return new RedisEmbedGrantRepository(openStore(EMBED_GRANT_REDIS_DEADLINE_MS), { environment });
}
