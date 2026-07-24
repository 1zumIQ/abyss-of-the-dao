import 'server-only';

import { createHash } from 'node:crypto';
import type { ConsumerPolicyId } from '@daoyuan/auth/contracts';
import { z } from 'zod';
import type { AuthEnvironment } from '@/modules/auth/session/server';
import {
  createUpstashRedisStore,
  readRedisRestConfig,
  type RedisStore,
} from '@/platform/redis/server';
import type {
  DpopRateLimitResult,
  DpopSecurityRepository,
} from '../dpop-security-repository';

const DPOP_SECURITY_REDIS_DEADLINE_MS = 2_000;

export const DPOP_RATE_LIMIT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('TTL', KEYS[1])
if type(count) ~= 'number' or type(ttl) ~= 'number' or ttl < 1 then
  return {-1, -1}
end
return {count, ttl}
`;

const rateResultSchema = z.tuple([
  z.coerce.number().int().positive(),
  z.coerce.number().int().positive(),
]);

export class RedisDpopSecurityRepository implements DpopSecurityRepository {
  private readonly rateLimitScript;

  constructor(
    private readonly store: RedisStore,
    private readonly config: Readonly<{ environment: AuthEnvironment }>,
  ) {
    this.rateLimitScript = store.createScript(DPOP_RATE_LIMIT_SCRIPT);
  }

  claimProof(
    policyId: ConsumerPolicyId,
    jkt: string,
    proofId: string,
    ttlSeconds: number,
  ): Promise<boolean> {
    if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 300) {
      throw new Error('DPoP security store unavailable');
    }
    const digest = createHash('sha256')
      .update(`${policyId}\0${jkt}\0${proofId}`, 'utf8')
      .digest('hex');
    return this.store.setIfAbsentWithExpiry(
      `daoyuan:auth:${this.config.environment}:dpop-proof:v1:${digest}`,
      '1',
      { seconds: ttlSeconds },
    );
  }

  private async consumeRateLimit(
    namespace: 'dpop-rate:v1' | 'dpop-exchange-rate:v1',
    policyId: ConsumerPolicyId,
    subject: string,
    maxRequests: number,
    windowSeconds: number,
  ): Promise<DpopRateLimitResult> {
    if (
      !Number.isSafeInteger(maxRequests)
      || maxRequests < 1
      || maxRequests > 10_000
      || !Number.isSafeInteger(windowSeconds)
      || windowSeconds < 1
      || windowSeconds > 3_600
      || !/^[a-f0-9]{64}$/u.test(subject)
    ) throw new Error('DPoP security store unavailable');
    const parsed = rateResultSchema.safeParse(await this.rateLimitScript.execute(
      [
        `daoyuan:auth:${this.config.environment}:${namespace}:${policyId}:${subject}`,
      ],
      [String(windowSeconds)],
    ));
    if (!parsed.success) throw new Error('DPoP security store unavailable');
    const [count, retryAfterSeconds] = parsed.data;
    return {
      allowed: count <= maxRequests,
      retryAfterSeconds: count <= maxRequests ? 0 : retryAfterSeconds,
    };
  }

  consumeRequest(
    policyId: ConsumerPolicyId,
    subject: string,
    maxRequests: number,
    windowSeconds: number,
  ): Promise<DpopRateLimitResult> {
    return this.consumeRateLimit(
      'dpop-rate:v1',
      policyId,
      subject,
      maxRequests,
      windowSeconds,
    );
  }

  consumeExchange(
    policyId: ConsumerPolicyId,
    subject: string,
    maxRequests: number,
    windowSeconds: number,
  ): Promise<DpopRateLimitResult> {
    return this.consumeRateLimit(
      'dpop-exchange-rate:v1',
      policyId,
      subject,
      maxRequests,
      windowSeconds,
    );
  }
}

export function createRuntimeDpopSecurityRepository(
  environment: AuthEnvironment,
  env: Record<string, string | undefined> = process.env,
): DpopSecurityRepository {
  const redis = readRedisRestConfig(env);
  const store = createUpstashRedisStore({
    ...redis,
    operationDeadlineMs: DPOP_SECURITY_REDIS_DEADLINE_MS,
    retry: { retries: 0 },
    enableAutoPipelining: false,
    enableTelemetry: false,
  });
  return new RedisDpopSecurityRepository(store, { environment });
}
