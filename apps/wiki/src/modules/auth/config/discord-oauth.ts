import {
  parseAuthOriginRuntimeConfigSchema,
  type AuthOriginRuntimeConfig,
  type AuthOriginRuntimeEnvVariable,
} from './auth-origin';
import type { AuthEnvironment } from './session';

export type DiscordOAuthRuntimeConfig = {
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
  primaryCookieName: string;
  embedCookieName: string;
  oauthCookiePrefix: string;
  secureCookies: boolean;
  authOrigin: string;
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
};

export type DiscordOAuthProviderConfig = AuthOriginRuntimeConfig & Readonly<{
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
}>;

export type DiscordOAuthRuntimeEnvVariable =
  | AuthOriginRuntimeEnvVariable
  | 'DAOYUAN_DISCORD_CLIENT_ID'
  | 'DAOYUAN_DISCORD_CLIENT_SECRET';

export type DiscordOAuthProviderConfigSchemaResult = Readonly<{
  config: DiscordOAuthProviderConfig | null;
  invalidVariables: readonly DiscordOAuthRuntimeEnvVariable[];
}>;

const DISCORD_CALLBACK_PATH = '/api/auth/discord/callback';

export function parseDiscordOAuthProviderConfigSchema(
  env: Readonly<Record<string, string | undefined>>,
): DiscordOAuthProviderConfigSchemaResult {
  const origin = parseAuthOriginRuntimeConfigSchema(env);
  const invalidVariables: DiscordOAuthRuntimeEnvVariable[] = [
    ...origin.invalidVariables,
  ];
  const clientId = env.DAOYUAN_DISCORD_CLIENT_ID;
  const clientSecret = env.DAOYUAN_DISCORD_CLIENT_SECRET;

  if (!clientId || clientId.trim() !== clientId || !/^\d{1,32}$/u.test(clientId)) {
    invalidVariables.push('DAOYUAN_DISCORD_CLIENT_ID');
  }
  if (!clientSecret || clientSecret.trim() !== clientSecret || clientSecret.length > 256) {
    invalidVariables.push('DAOYUAN_DISCORD_CLIENT_SECRET');
  }
  if (!origin.config || !clientId || !clientSecret || invalidVariables.length > 0) {
    return { config: null, invalidVariables };
  }
  return {
    config: {
      ...origin.config,
      clientId,
      clientSecret,
      callbackUrl: new URL(
        `${origin.config.authOrigin}${DISCORD_CALLBACK_PATH}`,
      ).toString(),
    },
    invalidVariables,
  };
}
