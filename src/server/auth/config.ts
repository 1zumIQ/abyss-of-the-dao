import 'server-only';

import { decodeCanonicalBase64Secret } from '../config-schema';
import {
  parseAuthSessionRuntimeConfigSchema,
  parseDiscordOAuthRuntimeConfigSchema,
  type AuthEnvironment,
} from './config-schema';

export type { AuthEnvironment } from './config-schema';

export type AuthSessionRuntimeConfig = {
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
  accountHmacSecret: Uint8Array;
  primaryCookieName: string;
  embedCookieName: string;
  oauthCookiePrefix: string;
  secureCookies: boolean;
};

export type DiscordOAuthRuntimeConfig = AuthSessionRuntimeConfig & {
  authOrigin: string;
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
};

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
  const accountHmacSecret = decodeCanonicalBase64Secret(env.APPLAUSE_IP_HMAC_SECRET, {
    minimumBytes: 32,
  });
  if (!owned || !accountHmacSecret) throw new AuthConfigError();
  return {
    ...owned,
    accountHmacSecret,
  };
}

export function readDiscordOAuthRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): DiscordOAuthRuntimeConfig {
  const session = readAuthSessionRuntimeConfig(env);
  const owned = parseDiscordOAuthRuntimeConfigSchema(env).config;
  if (!owned) throw new AuthConfigError();
  return {
    ...session,
    authOrigin: owned.authOrigin,
    clientId: owned.clientId,
    clientSecret: owned.clientSecret,
    callbackUrl: owned.callbackUrl,
  };
}
