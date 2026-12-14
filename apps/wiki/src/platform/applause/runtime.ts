import 'server-only';

import { after } from 'next/server';
import { readAuthPrincipal } from '@/platform/auth/server/principal';
import { AuthConfigError, readConsumerSubjectRuntimeConfig, readDpopConsumerRuntimeConfig } from '@/platform/auth/server';
import { createRedisDpopReplayPort, derivePseudonymousConsumerSubject } from '@daoyuan/auth/server/dpop-consumer';
import { authenticateDpopConsumerRequest } from '@daoyuan/auth/wiki/dpop-consumer';
import { admitWikiSiteRequest } from '@/platform/auth/site-rate-limit';
import type { ApplauseRuntimeServices } from '@daoyuan/applause/server/http';
import { createWikiRedisStore, readRedisRestConfig } from '@/platform/redis/server';
import { createWikiProviderRankingCache } from '#wiki/provider/ranking-cache';
import { readApplauseRankingEnvironment } from './config';
import { createApplauseRankingSnapshotService } from '@daoyuan/applause/server/ranking-snapshots';
import { createApplauseStorageKeyspace, RedisApplauseRepository } from '@daoyuan/applause/server/redis';
import type { ApplauseEnvironment, ApplauseRepository } from '@daoyuan/applause/application';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

let cachedStorage: ReturnType<typeof createStorageRuntime> | undefined;
let cachedSignature = '';
const REDIS_OPERATION_DEADLINE_MS = 2_000;

function createStorageRuntime(environment: ApplauseEnvironment, redis: ReturnType<typeof readRedisRestConfig>) {
  const redisStore = createWikiRedisStore(redis, REDIS_OPERATION_DEADLINE_MS);
  const repository = new RedisApplauseRepository(redisStore, {
    keyspace: createApplauseStorageKeyspace(environment),
  });
  const rankingCache = createWikiProviderRankingCache({ environment });
  return {
    redisStore,
    config: { environment },
    repository,
    rankingSnapshots: createApplauseRankingSnapshotService(
      repository,
      rankingCache,
      {
        schedule(task) {
          after(task);
        },
      },
    ),
  };
}

function getStorageRuntime(environment: ApplauseEnvironment) {
  const redis = readRedisRestConfig();
  const signature = [environment, redis.url, redis.token].join('\u0000');
  if (!cachedStorage || cachedSignature !== signature) {
    cachedStorage = createStorageRuntime(environment, redis);
    cachedSignature = signature;
  }
  return cachedStorage;
}

export function getApplauseRankingServices(): Pick<ApplauseRuntimeServices, 'config' | 'rankingSnapshots'> & {
  repository: Pick<ApplauseRepository, 'readPeriodRankings'>;
} {
  return getStorageRuntime(readApplauseRankingEnvironment());
}

/** `now` is the wall clock DPoP tokens and proofs are checked against; tests pass a fixed one. */
export function getApplauseRuntimeServices(
  { now }: Readonly<{ now?: () => Date }> = {},
): ApplauseRuntimeServices {
  const config = readConsumerSubjectRuntimeConfig();
  const { redisStore, ...storage } = getStorageRuntime(config.environment);
  return {
    ...storage,
    admitSiteRequest(subject) {
      return admitWikiSiteRequest(subject, config.environment);
    },
    authenticateAccount(request) {
      type Authentication = Awaited<ReturnType<ApplauseRuntimeServices['authenticateAccount']>>;
      return runPromise(Effect.gen(function* (): Effect.fn.Return<Authentication, unknown> {
        const hasDpopCredential = request.headers.has('authorization')
          || request.headers.has('dpop');
        if (hasDpopCredential) {
          let authConfig;
          try {
            authConfig = readDpopConsumerRuntimeConfig();
          } catch (cause) {
            return { unavailable: true, stage: 'config', reason: 'invalid-config', cause };
          }
          const authentication = yield* portStep(() => authenticateDpopConsumerRequest(
            request,
            authConfig,
            createRedisDpopReplayPort(redisStore, config.environment),
            now?.(),
          ));
          switch (authentication.kind) {
            case 'authenticated':
              return { identifier: authentication.subject };
            case 'unauthorized':
              return null;
            case 'unavailable':
              return { unavailable: true, stage: authentication.stage, reason: authentication.reason, cause: authentication.cause };
          }
        }
        return yield* Effect.gen(function* () {
          const principal = yield* portStep(() => readAuthPrincipal(request));
          return principal
            ? { identifier: derivePseudonymousConsumerSubject(principal.subject, config) }
            : null;
        }).pipe(
          Effect.catchDefect(Effect.fail),
          Effect.catchIf(
            (error) => error instanceof AuthConfigError,
            (error): Effect.Effect<Authentication> => Effect.succeed({ unavailable: true, stage: 'config', reason: 'invalid-config', cause: error }),
          ),
        );
      }));
    },
  };
}

export function resetApplauseRuntimeForTests(): void {
  cachedStorage = undefined;
  cachedSignature = '';
}
