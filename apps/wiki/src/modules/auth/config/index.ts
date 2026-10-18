import {
  parseAuthOriginRuntimeConfigSchema,
  type AuthOriginRuntimeConfig,
  type AuthOriginRuntimeEnvVariable,
} from './auth-origin';
import {
  parseDiscordOAuthProviderConfigSchema,
  type DiscordOAuthRuntimeConfig,
  type DiscordOAuthRuntimeEnvVariable,
} from './discord-oauth';
import {
  parseAuthSessionRuntimeConfigSchema,
  type AuthSessionRuntimeConfig,
  type AuthSessionRuntimeEnvVariable,
  type ConfigSchemaResult,
} from './session';

export { parseAuthSessionRuntimeConfigSchema } from './session';
export type {
  AuthEnvironment,
  AuthSessionRuntimeConfig,
  AuthSessionRuntimeEnvVariable,
} from './session';
export type { DiscordOAuthRuntimeConfig } from './discord-oauth';
export {
  parseAuthOriginRuntimeConfigSchema,
  type AuthOriginRuntimeConfig,
  type AuthOriginRuntimeEnvVariable,
} from './auth-origin';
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
