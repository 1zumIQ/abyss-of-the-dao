import 'server-only';

import { createRedisDpopReplayPort } from '@daoyuan/auth/server/dpop-consumer';
import { createDpopAttemptRepository } from '@daoyuan/auth/wiki/dpop-consumer';
import { createEmbedGrantRepository } from '@daoyuan/auth/wiki/embed-session';
import { createExternalEmbedAttemptRepository } from '@daoyuan/auth/wiki/external-embed';
import type { AuthEnvironment } from '@daoyuan/auth/session/config';
import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { createWikiRedisStore, readRedisRestConfig } from '@/platform/redis/server';

type RuntimeEnvironment = Record<string, string | undefined>;

type RuntimeRepositoryOptions = Readonly<{
  /** Runs the Redis operation deadlines; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>;

/** Opens Wiki Redis stores, each with the operation deadline its repository asks for. */
function wikiRedisStores(env: RuntimeEnvironment, options: RuntimeRepositoryOptions) {
  const redis = readRedisRestConfig(env);
  return (operationDeadlineMs: number) => createWikiRedisStore(redis, operationDeadlineMs, options);
}

export function createRuntimeDpopAttemptRepository(
  environment: AuthEnvironment,
  env: RuntimeEnvironment = process.env,
  options: RuntimeRepositoryOptions = {},
) {
  return createDpopAttemptRepository(environment, wikiRedisStores(env, options));
}

export function createRuntimeDpopReplayPort(
  environment: AuthEnvironment,
  env: RuntimeEnvironment = process.env,
  options: RuntimeRepositoryOptions = {},
) {
  return createRedisDpopReplayPort(wikiRedisStores(env, options)(2_000), environment);
}

export function createRuntimeEmbedGrantRepository(
  environment: AuthEnvironment,
  env: RuntimeEnvironment = process.env,
  options: RuntimeRepositoryOptions = {},
) {
  return createEmbedGrantRepository(environment, wikiRedisStores(env, options));
}

export function createRuntimeExternalEmbedAttemptRepository(
  environment: AuthEnvironment,
  env: RuntimeEnvironment = process.env,
  options: RuntimeRepositoryOptions = {},
) {
  return createExternalEmbedAttemptRepository(environment, wikiRedisStores(env, options));
}
