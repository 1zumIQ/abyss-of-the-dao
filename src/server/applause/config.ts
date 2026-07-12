import 'server-only';

import { createHmac } from 'node:crypto';
import ipaddr from 'ipaddr.js';
import { readRedisRestConfig } from '../redis-rest-config';

export type ApplauseEnvironment = 'production' | 'preview' | 'development';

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

function parseEnvironment(value: string | undefined): ApplauseEnvironment {
  if (value === 'production' || value === 'preview' || value === 'development') return value;
  throw new ApplauseConfigError();
}

function decodeHmacSecret(value: string | undefined): Uint8Array {
  if (!value || value.trim() !== value || value.length % 4 !== 0) throw new ApplauseConfigError();
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new ApplauseConfigError();
  }
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length < 32 || decoded.toString('base64') !== value) throw new ApplauseConfigError();
  return decoded;
}

export function readApplauseRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): ApplauseRuntimeConfig {
  const environment = parseEnvironment(env.VERCEL_ENV);
  let redis: ReturnType<typeof readRedisRestConfig>;
  try {
    redis = readRedisRestConfig(env);
  } catch {
    throw new ApplauseConfigError();
  }

  return {
    environment,
    redisUrl: redis.url,
    redisToken: redis.token,
    ipHmacSecret: decodeHmacSecret(env.APPLAUSE_IP_HMAC_SECRET),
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

const UNKNOWN_JA4 = 'unknown-ja4';

export function normalizeTrustedVercelJa4(value: string | null): string | null {
  if (value == null || value !== value.trim()) return null;
  return /^[a-z0-9_]{1,128}$/.test(value) ? value : null;
}

export function getApplauseFingerprintIdentifier(
  trustedIpHeader: string | null,
  trustedJa4Header: string | null,
  secret: Uint8Array,
): { identifier: string; unknown: boolean } {
  const normalizedIp = normalizeTrustedVercelIp(trustedIpHeader);
  if (!normalizedIp) return { identifier: 'unknown', unknown: true };

  const normalizedJa4 = normalizeTrustedVercelJa4(trustedJa4Header) ?? UNKNOWN_JA4;
  const message = [
    'applause-browser-fingerprint:v1',
    `${Buffer.byteLength(normalizedIp, 'ascii')}:${normalizedIp}`,
    `${Buffer.byteLength(normalizedJa4, 'ascii')}:${normalizedJa4}`,
  ].join('\u0000');
  return {
    identifier: createHmac('sha256', secret).update(message, 'ascii').digest('hex'),
    unknown: false,
  };
}
