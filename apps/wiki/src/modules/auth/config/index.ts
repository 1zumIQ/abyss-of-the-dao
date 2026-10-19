import {
  parseAuthOriginRuntimeConfigSchema,
  parseAuthSessionRuntimeConfigSchema,
  type AuthOriginRuntimeConfig,
  type AuthOriginRuntimeEnvVariable,
  type AuthSessionRuntimeConfig,
  type AuthSessionRuntimeEnvVariable,
  type ConfigSchemaResult,
} from '@daoyuan/auth/session/config';
import {
  parseDiscordOAuthProviderConfigSchema,
  type DiscordOAuthRuntimeConfig,
  type DiscordOAuthRuntimeEnvVariable,
} from './discord-oauth';

export {
  parseAuthOriginRuntimeConfigSchema,
  parseAuthSessionRuntimeConfigSchema,
  type AuthEnvironment,
  type AuthOriginRuntimeConfig,
  type AuthOriginRuntimeEnvVariable,
  type AuthSessionRuntimeConfig,
  type AuthSessionRuntimeEnvVariable,
} from '@daoyuan/auth/session/config';
export type { DiscordOAuthRuntimeConfig } from './discord-oauth';
export {
  parseDiscordOAuthProviderConfigSchema,
  type DiscordOAuthProviderConfig,
  type DiscordOAuthRuntimeEnvVariable,
} from './discord-oauth';

export type AuthOwnedSessionRuntimeConfig = AuthSessionRuntimeConfig;
export type AuthOwnedDiscordOAuthRuntimeConfig = DiscordOAuthRuntimeConfig;
export type AuthRuntimeEnvVariable = AuthSessionRuntimeEnvVariable | DiscordOAuthRuntimeEnvVariable;
export type DpopConsumerRuntimeConfig = AuthSessionRuntimeConfig & AuthOriginRuntimeConfig;
export type DpopConsumerRuntimeEnvVariable =
  | AuthSessionRuntimeEnvVariable
  | AuthOriginRuntimeEnvVariable;

export function parseDpopConsumerRuntimeConfigSchema(
  env: Readonly<Record<string, string | undefined>>,
): ConfigSchemaResult<DpopConsumerRuntimeConfig, DpopConsumerRuntimeEnvVariable> {
  const session = parseAuthSessionRuntimeConfigSchema(env);
  const origin = parseAuthOriginRuntimeConfigSchema(env);
  const invalidVariables = [...new Set([
    ...session.invalidVariables,
    ...origin.invalidVariables,
  ])];
  if (!session.config || !origin.config || invalidVariables.length > 0) {
    return { config: null, invalidVariables };
  }
  return {
    config: {
      ...session.config,
      ...origin.config,
    },
    invalidVariables,
  };
}

export function parseDiscordOAuthRuntimeConfigSchema(
  env: Readonly<Record<string, string | undefined>>,
): ConfigSchemaResult<DiscordOAuthRuntimeConfig, AuthRuntimeEnvVariable> {
  const session = parseAuthSessionRuntimeConfigSchema(env);
  const provider = parseDiscordOAuthProviderConfigSchema(env);
  const invalidVariables = [...new Set([
    ...session.invalidVariables,
    ...provider.invalidVariables,
  ])];
  if (!session.config || !provider.config || invalidVariables.length > 0) {
    return { config: null, invalidVariables };
  }
  return {
    config: {
      ...session.config,
      ...provider.config,
    },
    invalidVariables,
  };
}
