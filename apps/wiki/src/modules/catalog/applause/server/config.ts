import 'server-only';

import { createHmac } from 'node:crypto';
import ipaddr from 'ipaddr.js';
import {
  derivePseudonymousConsumerSubject,
} from '@daoyuan/auth/server/dpop-consumer';
import { parseConsumerSubjectRuntimeConfigSchema } from '@daoyuan/auth/consumer-subject/config';
import type { ApplauseEnvironment } from '@daoyuan/applause/application';
import {
  WIKI_TRUSTED_CLIENT_IP_HEADER,
} from '#wiki/provider/request-identity';

export type { ApplauseEnvironment } from '@daoyuan/applause/application';

export type ApplauseRuntimeConfig = {
  environment: ApplauseEnvironment;
  ipHmacSecret: Uint8Array;
};

export class ApplauseConfigError extends Error {
  /** Names of the missing or malformed variables; values are never kept. */
  constructor(readonly invalidVariables: readonly string[], options?: ErrorOptions) {
    super('Applause runtime is unavailable', options);
    this.name = 'ApplauseConfigError';
  }
}

export function readApplauseRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): ApplauseRuntimeConfig {
  const { config: owned, invalidVariables } = parseConsumerSubjectRuntimeConfigSchema(env);
  if (!owned) throw new ApplauseConfigError(invalidVariables);
  return {
    environment: owned.environment,
    ipHmacSecret: owned.hmacSecret,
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

export function readTrustedClientIpHeader(request: Request): string | null {
  return request.headers.get(WIKI_TRUSTED_CLIENT_IP_HEADER);
}
