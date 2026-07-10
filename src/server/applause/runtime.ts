import 'server-only';

import { Redis } from '@upstash/redis';
import { getApplauseSourceIdentifier, readApplauseRuntimeConfig, type ApplauseRuntimeConfig } from './config';
import { createApplauseStorageKeyspace } from './storage-keys';
import { UpstashApplauseRepository, type ApplauseRepository } from './store';

export type ApplauseRuntimeServices = {
  config: ApplauseRuntimeConfig;
  repository: ApplauseRepository;
  identifySource(header: string | null): { identifier: string; unknown: boolean };
};

let cachedServices: ApplauseRuntimeServices | undefined;
let cachedSignature = '';

function configSignature(config: ApplauseRuntimeConfig): string {
  return [
    config.environment,
    config.redisUrl,
    config.redisToken,
    Buffer.from(config.ipHmacSecret).toString('base64'),
  ].join('\u0000');
}

export function getApplauseRuntimeServices(): ApplauseRuntimeServices {
  const config = readApplauseRuntimeConfig();
  const signature = configSignature(config);
  if (cachedServices && cachedSignature === signature) return cachedServices;

  const redis = new Redis({
    url: config.redisUrl,
    token: config.redisToken,
    retry: { retries: 0 },
    signal: () => AbortSignal.timeout(2000),
    enableTelemetry: false,
  });

  cachedServices = {
    config,
    repository: new UpstashApplauseRepository(redis, {
      keyspace: createApplauseStorageKeyspace(config.environment),
    }),
    identifySource(header) {
      return getApplauseSourceIdentifier(header, config.ipHmacSecret);
    },
  };
  cachedSignature = signature;
  return cachedServices;
}

export function resetApplauseRuntimeForTests(): void {
  cachedServices = undefined;
  cachedSignature = '';
}
