import 'server-only';

import {
  parseAuthSessionRuntimeConfigSchema,
  parseDpopConsumerRuntimeConfigSchema,
  parseDiscordOAuthRuntimeConfigSchema,
  type AuthSessionRuntimeConfig,
  type DpopConsumerRuntimeConfig,
  type DiscordOAuthRuntimeConfig,
} from '@/modules/auth/config';

export type { AuthEnvironment } from '@/modules/auth/config';
export type {
  AuthSessionRuntimeConfig,
  DpopConsumerRuntimeConfig,
  DiscordOAuthRuntimeConfig,
} from '@/modules/auth/config';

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
