import 'server-only';

import { createHmac } from 'node:crypto';
import ipaddr from 'ipaddr.js';
import { readRedisRestConfig } from '../redis/config';
import {
  parseApplauseRuntimeConfigSchema,
  type ApplauseEnvironment,
} from './config-schema';

export type { ApplauseEnvironment } from './config-schema';

export type ApplauseRuntimeConfig = {
  environment: ApplauseEnvironment;
  redisUrl: string;
  redisToken: string;
  ipHmacSecret: Uint8Array;
};

export class ApplauseConfigError extends Error {
  constructor() {
    super('Applause runtime is unavailable');
    this.name = 'ApplauseConfigError';
  }
}

export function readApplauseRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): ApplauseRuntimeConfig {
  const owned = parseApplauseRuntimeConfigSchema(env).config;
  if (!owned) throw new ApplauseConfigError();
  let redis: ReturnType<typeof readRedisRestConfig>;
  try {
    redis = readRedisRestConfig(env);
  } catch {
    throw new ApplauseConfigError();
  }

  return {
    environment: owned.environment,
    redisUrl: redis.url,
    redisToken: redis.token,
    ipHmacSecret: owned.ipHmacSecret,
  };
}

export function normalizeTrustedVercelIp(value: string | null): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (
    !trimmed
    || trimmed.includes(',')
    || trimmed.includes('%')
    || /[\u0000-\u001f\u007f\s]/u.test(trimmed)
  ) return null;

  try {
    if (!trimmed.includes(':') && !ipaddr.IPv4.isValidFourPartDecimal(trimmed)) return null;
    const address = ipaddr.parse(trimmed);
    return address.kind() === 'ipv4'
      ? address.toString()
      : address.toNormalizedString();
  } catch {
    return null;
  }
}

export function getApplauseSourceIdentifier(
  trustedIpHeader: string | null,
  secret: Uint8Array,
): { identifier: string; unknown: boolean } {
  const normalizedIp = normalizeTrustedVercelIp(trustedIpHeader);
  if (!normalizedIp) return { identifier: 'unknown', unknown: true };
  return {
    identifier: createHmac('sha256', secret).update(normalizedIp).digest('hex'),
    unknown: false,
  };
}
