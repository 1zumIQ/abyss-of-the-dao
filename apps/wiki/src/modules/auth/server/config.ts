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
  constructor() {
    super('Authentication runtime is unavailable');
    this.name = 'AuthConfigError';
  }
}

export function readAuthSessionRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): AuthSessionRuntimeConfig {
  const owned = parseAuthSessionRuntimeConfigSchema(env).config;
  if (!owned) throw new AuthConfigError();
  return owned;
}

export function readDiscordOAuthRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): DiscordOAuthRuntimeConfig {
  const owned = parseDiscordOAuthRuntimeConfigSchema(env).config;
  if (!owned) throw new AuthConfigError();
  return owned;
}

export function readDpopConsumerRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): DpopConsumerRuntimeConfig {
  const owned = parseDpopConsumerRuntimeConfigSchema(env).config;
  if (!owned) throw new AuthConfigError();
  return owned;
}
