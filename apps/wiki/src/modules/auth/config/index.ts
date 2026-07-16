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
  parseDiscordOAuthProviderConfigSchema,
  type DiscordOAuthProviderConfig,
  type DiscordOAuthRuntimeEnvVariable,
} from './discord-oauth';

export type AuthOwnedSessionRuntimeConfig = AuthSessionRuntimeConfig;
export type AuthOwnedDiscordOAuthRuntimeConfig = DiscordOAuthRuntimeConfig;
export type AuthRuntimeEnvVariable = AuthSessionRuntimeEnvVariable | DiscordOAuthRuntimeEnvVariable;

export function parseDiscordOAuthRuntimeConfigSchema(
  env: Readonly<Record<string, string | undefined>>,
): ConfigSchemaResult<DiscordOAuthRuntimeConfig, AuthRuntimeEnvVariable> {
  const session = parseAuthSessionRuntimeConfigSchema(env);
  const provider = parseDiscordOAuthProviderConfigSchema(env);
  const invalidVariables = [...session.invalidVariables, ...provider.invalidVariables];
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
