import 'server-only';

import {
  parseConsumerSubjectRuntimeConfigSchema,
  type ConsumerSubjectRuntimeConfig,
} from '@daoyuan/auth/consumer-subject/config';
import {
  parseDpopConsumerRuntimeConfigSchema,
  parseDiscordOAuthRuntimeConfigSchema,
  type DpopConsumerRuntimeConfig,
  type DiscordOAuthRuntimeConfig,
} from '@daoyuan/auth/wiki/config';
import {
  parseAuthSessionRuntimeConfigSchema,
  type AuthSessionRuntimeConfig,
} from '@daoyuan/auth/session/config';

export type {
  DpopConsumerRuntimeConfig,
  DiscordOAuthRuntimeConfig,
} from '@daoyuan/auth/wiki/config';
export type { AuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';

export class AuthConfigError extends Error {
  /** Names of the missing or malformed variables; values are never kept. */
  constructor(readonly invalidVariables: readonly string[], options?: ErrorOptions) {
    super('Authentication runtime is unavailable', options);
    this.name = 'AuthConfigError';
  }
}

export function readAuthSessionRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): AuthSessionRuntimeConfig {
  const { config, invalidVariables } = parseAuthSessionRuntimeConfigSchema(env);
  if (!config) throw new AuthConfigError(invalidVariables);
  return config;
}

export function readDiscordOAuthRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): DiscordOAuthRuntimeConfig {
  const { config, invalidVariables } = parseDiscordOAuthRuntimeConfigSchema(env);
  if (!config) throw new AuthConfigError(invalidVariables);
  return config;
}

export function readDpopConsumerRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): DpopConsumerRuntimeConfig {
  const { config, invalidVariables } = parseDpopConsumerRuntimeConfigSchema(env);
  if (!config) throw new AuthConfigError(invalidVariables);
  return config;
}

export function readConsumerSubjectRuntimeConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ConsumerSubjectRuntimeConfig {
  const { config, invalidVariables } = parseConsumerSubjectRuntimeConfigSchema(env);
  if (!config) throw new AuthConfigError(invalidVariables);
  return config;
}
