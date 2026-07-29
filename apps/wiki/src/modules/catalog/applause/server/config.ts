import 'server-only';

import { createHmac } from 'node:crypto';
import ipaddr from 'ipaddr.js';
import {
  derivePseudonymousConsumerSubject,
} from '@daoyuan/auth/server/dpop-consumer';
import {
  parseApplauseRuntimeConfigSchema,
  type ApplauseEnvironment,
} from '@daoyuan/catalog/applause/protocol';

export type { ApplauseEnvironment } from '@daoyuan/catalog/applause/protocol';

export type ApplauseRuntimeConfig = {
  environment: ApplauseEnvironment;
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
  return {
    environment: owned.environment,
    ipHmacSecret: owned.ipHmacSecret,
  };
}

export function getApplauseAccountIdentifier(
  discordSubject: string,
  config: Pick<ApplauseRuntimeConfig, 'environment' | 'ipHmacSecret'>,
): string {
  return derivePseudonymousConsumerSubject(discordSubject, {
    environment: config.environment,
    hmacSecret: config.ipHmacSecret,
  });
}

export function normalizeTrustedClientIp(value: string | null): string | null {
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
  const normalizedIp = normalizeTrustedClientIp(trustedIpHeader);
  if (!normalizedIp) return { identifier: 'unknown', unknown: true };
  return {
    identifier: createHmac('sha256', secret).update(normalizedIp).digest('hex'),
    unknown: false,
  };
}

export function readTrustedClientIpHeader(
  request: Request,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  const headerName = env.DAOYUAN_ENVIRONMENT === undefined
    ? 'x-vercel-forwarded-for'
    : 'cf-connecting-ip';
  return request.headers.get(headerName);
}
