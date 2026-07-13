import 'server-only';

import { randomBytes } from 'node:crypto';
import { Redis } from '@upstash/redis';
import { readRedisRestConfig } from '../redis-rest-config';
import type { AuthSessionRuntimeConfig } from './config';

export const EMBED_GRANT_TTL_SECONDS = 5 * 60;
const EMBED_GRANT_REDIS_DEADLINE_MS = 2_000;

function grantKey(config: AuthSessionRuntimeConfig, grant: string): string {
  return `daoyuan:auth:${config.environment}:embed-grant:v1:${grant}`;
}

function redis(env: Record<string, string | undefined>): Redis {
  return new Redis({
    ...readRedisRestConfig(env),
    retry: { retries: 0 },
    signal: () => AbortSignal.timeout(EMBED_GRANT_REDIS_DEADLINE_MS),
    enableAutoPipelining: false,
    enableTelemetry: false,
  });
}

export async function createEmbedGrant(
  token: string,
  config: AuthSessionRuntimeConfig,
  env: Record<string, string | undefined> = process.env,
): Promise<string> {
  const grant = randomBytes(24).toString('base64url');
  const result = await redis(env).set(grantKey(config, grant), token, {
    ex: EMBED_GRANT_TTL_SECONDS,
    nx: true,
  });
  if (result !== 'OK') throw new Error('Embed grant unavailable');
  return grant;
}

export async function redeemEmbedGrant(
  grant: string,
  config: AuthSessionRuntimeConfig,
  env: Record<string, string | undefined> = process.env,
): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{32,64}$/u.test(grant)) return null;
  const value = await redis(env).getdel<unknown>(grantKey(config, grant));
  return typeof value === 'string' && value.length <= 4096 ? value : null;
}
