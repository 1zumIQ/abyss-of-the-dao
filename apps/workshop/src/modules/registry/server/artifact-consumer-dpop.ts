import 'server-only';

import { Redis } from '@upstash/redis';
import {
  SYSTEM_DPOP_CONSUMER_CLOCK,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
  authenticateDpopConsumerRequest,
  createDpopProofReplayKey,
  type DpopConsumerClockPort,
  type DpopConsumerReplayClaim,
  type DpopConsumerReplayPort,
} from '@daoyuan/auth/server/dpop-consumer';
import {
  parseAuthOriginRuntimeConfigSchema,
  parseAuthSessionRuntimeConfigSchema,
  type AuthEnvironment,
} from '@daoyuan/auth/session/config';
import { z } from 'zod';

import type {
  ArtifactConsumerDpopVerifier,
} from './artifact-consumer-auth';

const DPOP_REPLAY_DEADLINE_MS = 2_000;
const replayWriteResultSchema = z.union([z.literal('OK'), z.null()]);

export type ArtifactDpopReplayStore = Readonly<{
  setIfAbsent(
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<unknown>;
}>;

async function withDeadline<Result>(operation: Promise<Result>): Promise<Result> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(
      () => reject(new Error('Artifact DPoP replay operation timed out')),
      DPOP_REPLAY_DEADLINE_MS,
    );
    timeoutId.unref?.();
  });
  return Promise.race([operation, timeout]).finally(() => {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  });
}

export function createArtifactDpopReplayPort(options: Readonly<{
  environment: AuthEnvironment;
  store: ArtifactDpopReplayStore;
}>): DpopConsumerReplayPort {
  return Object.freeze({
    async claimProof(claim: DpopConsumerReplayClaim) {
      if (
        !Number.isSafeInteger(claim.ttlSeconds)
        || claim.ttlSeconds < 1
        || claim.ttlSeconds > 300
      ) {
        throw new TypeError('Artifact DPoP replay claim is invalid');
      }
      const result = replayWriteResultSchema.parse(await withDeadline(
        options.store.setIfAbsent(
          createDpopProofReplayKey(options.environment, claim),
          '1',
          claim.ttlSeconds,
        ),
      ));
      return result === 'OK';
    },
  });
}

export function createUpstashArtifactDpopReplayStore(config: Readonly<{
  url: string;
  token: string;
}>): ArtifactDpopReplayStore {
  const redis = new Redis({
    url: z.url().startsWith('https://').parse(config.url),
    token: z.string().min(1).max(4_096).regex(/^\S+$/u).parse(config.token),
    retry: { retries: 0 },
    enableAutoPipelining: false,
    enableTelemetry: false,
  });
  return Object.freeze({
    setIfAbsent(key, value, ttlSeconds) {
      return redis.set(key, value, { nx: true, ex: ttlSeconds });
    },
  });
}

export function createArtifactConsumerDpopVerifier(options: Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  replay: DpopConsumerReplayPort;
  clock?: DpopConsumerClockPort;
}>): ArtifactConsumerDpopVerifier {
  const session = parseAuthSessionRuntimeConfigSchema(options.environment).config;
  const origin = parseAuthOriginRuntimeConfigSchema(options.environment).config;
  if (!session || !origin) {
    throw new TypeError('Artifact DPoP runtime is unavailable');
  }
  const clock = options.clock ?? SYSTEM_DPOP_CONSUMER_CLOCK;

  return async (request, resource) => {
    let requestUrl: URL;
    try {
      requestUrl = new URL(request.url);
    } catch {
      return Object.freeze({ kind: 'unauthenticated' });
    }
    if (
      request.method !== resource.method
      || requestUrl.pathname !== resource.canonicalPath
      || requestUrl.search !== ''
      || requestUrl.hash !== ''
    ) {
      return Object.freeze({ kind: 'unauthenticated' });
    }
    const authentication = await authenticateDpopConsumerRequest(request, {
      policy: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      tokenConfig: {
        environment: session.environment,
        sessionSecret: session.sessionSecret,
      },
      publicOrigin: origin.authOrigin,
      replay: options.replay,
      clock,
    });
    switch (authentication.kind) {
      case 'authenticated':
        return Object.freeze({
          kind: 'authenticated',
          subject: authentication.subject,
        });
      case 'unavailable':
        return Object.freeze({ kind: 'unavailable' });
      case 'unauthorized':
        return Object.freeze({ kind: 'unauthenticated' });
    }
  };
}
