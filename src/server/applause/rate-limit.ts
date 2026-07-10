import 'server-only';

import { Ratelimit } from '@upstash/ratelimit';
import type { Redis } from '@upstash/redis';
import type { ApplauseEnvironment } from './config';

export type ApplauseLimitDecision =
  | { kind: 'allowed' }
  | { kind: 'denied'; resetAt: number }
  | { kind: 'unavailable' };

export interface ApplauseRateLimiters {
  sourceRead(identifier: string, unknown: boolean): Promise<ApplauseLimitDecision>;
  globalRead(): Promise<ApplauseLimitDecision>;
  sourceWrite(identifier: string, unknown: boolean): Promise<ApplauseLimitDecision>;
  globalWrite(): Promise<ApplauseLimitDecision>;
  sourceDelta10s(identifier: string, unknown: boolean, delta: number): Promise<ApplauseLimitDecision>;
  sourceDelta10m(identifier: string, unknown: boolean, delta: number): Promise<ApplauseLimitDecision>;
  sourceDelta24h(identifier: string, unknown: boolean, delta: number): Promise<ApplauseLimitDecision>;
  globalDelta1m(delta: number): Promise<ApplauseLimitDecision>;
}

export class BoundedExpiryMap extends Map<string, number> {
  constructor(private readonly capacity = 2048) {
    super();
  }

  override set(key: string, value: number): this {
    const now = Date.now();
    for (const [candidate, expiresAt] of this) {
      if (expiresAt < now) super.delete(candidate);
    }
    if (!this.has(key) && this.size >= this.capacity) {
      const oldest = this.keys().next().value as string | undefined;
      if (oldest !== undefined) super.delete(oldest);
    }
    if (this.has(key)) super.delete(key);
    return super.set(key, value);
  }
}

type RateRedis = Pick<Redis, 'evalsha' | 'get' | 'set'>;

type SourceLimiterPair = {
  known: Ratelimit;
  unknown: Ratelimit;
};

export const APPLAUSE_LIMITER_SUFFIXES = [
  'src-read-req',
  'global-read-req',
  'src-write-req',
  'global-write-req',
  'src-delta-10s',
  'src-delta-10m',
  'src-delta-24h',
  'global-delta-1m',
] as const;

export function getApplauseLimiterPrefix(environment: ApplauseEnvironment, name: string): string {
  return `applause:v1:${environment}:rl:${name}`;
}

function sourcePair(
  redis: RateRedis,
  environment: ApplauseEnvironment,
  name: string,
  knownLimit: number,
  unknownLimit: number,
  window: `${number}${'s' | 'm' | 'h'}`,
): SourceLimiterPair {
  const ephemeralCache = new BoundedExpiryMap();
  const make = (limit: number) => new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(limit, window),
    prefix: getApplauseLimiterPrefix(environment, name),
    ephemeralCache,
    timeout: 1000,
    analytics: false,
    enableProtection: false,
    dynamicLimits: false,
  });
  return { known: make(knownLimit), unknown: make(unknownLimit) };
}

function globalLimiter(
  redis: RateRedis,
  environment: ApplauseEnvironment,
  name: string,
  limit: number,
): Ratelimit {
  return new Ratelimit({
    redis,
    limiter: Ratelimit.fixedWindow(limit, '1m'),
    prefix: getApplauseLimiterPrefix(environment, name),
    ephemeralCache: false,
    timeout: 1000,
    analytics: false,
    enableProtection: false,
    dynamicLimits: false,
  });
}

async function decide(limiter: Ratelimit, identifier: string, rate = 1): Promise<ApplauseLimitDecision> {
  try {
    const result = await limiter.limit(identifier, { rate });
    void result.pending.catch(() => undefined);
    if (result.reason === 'timeout') return { kind: 'unavailable' };
    if (result.success) return { kind: 'allowed' };
    if (!Number.isFinite(result.reset)) return { kind: 'unavailable' };
    return { kind: 'denied', resetAt: result.reset };
  } catch {
    return { kind: 'unavailable' };
  }
}

export class UpstashApplauseRateLimiters implements ApplauseRateLimiters {
  private readonly readRequest: SourceLimiterPair;
  private readonly globalReadRequest: Ratelimit;
  private readonly writeRequest: SourceLimiterPair;
  private readonly globalWriteRequest: Ratelimit;
  private readonly delta10s: SourceLimiterPair;
  private readonly delta10m: SourceLimiterPair;
  private readonly delta24h: SourceLimiterPair;
  private readonly globalDelta: Ratelimit;

  constructor(redis: RateRedis, environment: ApplauseEnvironment) {
    this.readRequest = sourcePair(redis, environment, 'src-read-req', 120, 30, '1m');
    this.globalReadRequest = globalLimiter(redis, environment, 'global-read-req', 2000);
    this.writeRequest = sourcePair(redis, environment, 'src-write-req', 24, 12, '10s');
    this.globalWriteRequest = globalLimiter(redis, environment, 'global-write-req', 2000);
    this.delta10s = sourcePair(redis, environment, 'src-delta-10s', 300, 200, '10s');
    this.delta10m = sourcePair(redis, environment, 'src-delta-10m', 3000, 1000, '10m');
    this.delta24h = sourcePair(redis, environment, 'src-delta-24h', 20000, 5000, '24h');
    this.globalDelta = globalLimiter(redis, environment, 'global-delta-1m', 100000);
  }

  sourceRead(identifier: string, unknown: boolean) {
    return decide(unknown ? this.readRequest.unknown : this.readRequest.known, identifier);
  }

  globalRead() {
    return decide(this.globalReadRequest, 'global');
  }

  sourceWrite(identifier: string, unknown: boolean) {
    return decide(unknown ? this.writeRequest.unknown : this.writeRequest.known, identifier);
  }

  globalWrite() {
    return decide(this.globalWriteRequest, 'global');
  }

  sourceDelta10s(identifier: string, unknown: boolean, delta: number) {
    return decide(unknown ? this.delta10s.unknown : this.delta10s.known, identifier, delta);
  }

  sourceDelta10m(identifier: string, unknown: boolean, delta: number) {
    return decide(unknown ? this.delta10m.unknown : this.delta10m.known, identifier, delta);
  }

  sourceDelta24h(identifier: string, unknown: boolean, delta: number) {
    return decide(unknown ? this.delta24h.unknown : this.delta24h.known, identifier, delta);
  }

  globalDelta1m(delta: number) {
    return decide(this.globalDelta, 'global', delta);
  }
}
