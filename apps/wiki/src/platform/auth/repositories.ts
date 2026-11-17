import 'server-only';

import { createRedisDpopReplayPort } from '@daoyuan/auth/server/dpop-consumer';
import { createDpopAttemptRepository } from '@daoyuan/auth/wiki/dpop-consumer';
import { createEmbedGrantRepository } from '@daoyuan/auth/wiki/embed-session';
import { createExternalEmbedAttemptRepository } from '@daoyuan/auth/wiki/external-embed';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import { createWikiRedisStore, readRedisRestConfig } from '@/platform/redis/server';

type RuntimeEnvironment = Record<string, string | undefined>;

/** Opens Wiki Redis stores, each with the operation deadline its repository asks for. */
function wikiRedisStores(env: RuntimeEnvironment) {
  const redis = readRedisRestConfig(env);
  return (operationDeadlineMs: number) => createWikiRedisStore(redis, operationDeadlineMs);
}

export function createRuntimeDpopAttemptRepository(
  environment: AuthEnvironment,
  env: RuntimeEnvironment = process.env,
) {
  return createDpopAttemptRepository(environment, wikiRedisStores(env));
}

export function createRuntimeDpopReplayPort(
  environment: AuthEnvironment,
  env: RuntimeEnvironment = process.env,
) {
  return createRedisDpopReplayPort(wikiRedisStores(env)(2_000), environment);
}

export function createRuntimeEmbedGrantRepository(
  environment: AuthEnvironment,
  env: RuntimeEnvironment = process.env,
) {
  return createEmbedGrantRepository(environment, wikiRedisStores(env));
}

export function createRuntimeExternalEmbedAttemptRepository(
  environment: AuthEnvironment,
  env: RuntimeEnvironment = process.env,
) {
  return createExternalEmbedAttemptRepository(environment, wikiRedisStores(env));
}
