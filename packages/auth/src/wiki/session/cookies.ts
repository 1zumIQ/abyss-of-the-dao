import 'server-only';

import type { AuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { AUTH_SESSION_TTL_SECONDS } from '@daoyuan/auth/session/server';

export const EMBED_COOKIE_PROBE_TTL_SECONDS = 60;

/** Auth Cookies whose attributes follow the session runtime config's security mode. */
export type AuthCookie = 'primary' | 'embed';

type CookieResponse = {
  cookies: {
    set(cookie: {
      name: string;
      value: string;
      httpOnly: boolean;
      secure: boolean;
      sameSite: 'lax' | 'none';
      partitioned?: boolean;
      path: string;
      maxAge: number;
      expires?: Date;
    }): unknown;
  };
};

type CookieAttributes = {
  maxAge: number;
  partitioned?: boolean;
  sameSite: 'lax' | 'none';
};

const AUTH_COOKIE_ATTRIBUTES: Record<AuthCookie, { maxAge: number; partitioned: boolean }> = {
  primary: { maxAge: AUTH_SESSION_TTL_SECONDS, partitioned: false },
  embed: { maxAge: AUTH_SESSION_TTL_SECONDS, partitioned: true },
};

function sessionSameSite(config: AuthSessionRuntimeConfig): CookieAttributes['sameSite'] {
  return config.secureCookies ? 'none' : 'lax';
}

function writeCookie(
  response: CookieResponse,
  config: AuthSessionRuntimeConfig,
  name: string,
  value: string,
  attributes: CookieAttributes,
): void {
  response.cookies.set({
    name,
    value,
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: attributes.sameSite,
    ...(attributes.partitioned && config.secureCookies ? { partitioned: true } : {}),
    path: '/',
    maxAge: attributes.maxAge,
    ...(attributes.maxAge === 0 ? { expires: new Date(0) } : {}),
  });
}

function authCookieName(config: AuthSessionRuntimeConfig, cookie: AuthCookie): string {
  return cookie === 'primary' ? config.primaryCookieName : config.embedCookieName;
}

/**
 * Names each probe's Cookie after its challenge, so overlapping probes in one
 * partition cannot overwrite or clear another probe's Cookie.
 */
export function embedProbeCookieName(config: AuthSessionRuntimeConfig, challenge: string): string {
  const prefix = config.secureCookies
    ? '__Host-daoyuan-embed-cookie-probe-'
    : 'daoyuan-embed-cookie-probe-development-';
  return `${prefix}${challenge.slice(0, 16)}`;
}

export function setEmbedProbeCookie(
  response: CookieResponse,
  config: AuthSessionRuntimeConfig,
  challenge: string,
): void {
  writeCookie(response, config, embedProbeCookieName(config, challenge), challenge, {
    maxAge: EMBED_COOKIE_PROBE_TTL_SECONDS,
    partitioned: true,
    sameSite: sessionSameSite(config),
  });
}

export function clearEmbedProbeCookie(
  response: CookieResponse,
  config: AuthSessionRuntimeConfig,
  challenge: string,
): void {
  writeCookie(response, config, embedProbeCookieName(config, challenge), '', {
    maxAge: 0,
    partitioned: true,
    sameSite: sessionSameSite(config),
  });
}

export function setAuthCookie(
  response: CookieResponse,
  config: AuthSessionRuntimeConfig,
  cookie: AuthCookie,
  value: string,
): void {
  writeCookie(response, config, authCookieName(config, cookie), value, {
    ...AUTH_COOKIE_ATTRIBUTES[cookie],
    sameSite: sessionSameSite(config),
  });
}

export function clearAuthCookies(
  response: CookieResponse,
  config: AuthSessionRuntimeConfig,
  ...cookies: AuthCookie[]
): void {
  for (const cookie of cookies) {
    writeCookie(response, config, authCookieName(config, cookie), '', {
      maxAge: 0,
      partitioned: AUTH_COOKIE_ATTRIBUTES[cookie].partitioned,
      sameSite: sessionSameSite(config),
    });
  }
}

export function setOAuthStateCookie(
  response: CookieResponse,
  config: AuthSessionRuntimeConfig,
  name: string,
  value: string,
): void {
  writeCookie(response, config, name, value, { sameSite: 'lax', maxAge: 10 * 60 });
}

export function clearOAuthStateCookie(
  response: CookieResponse,
  config: AuthSessionRuntimeConfig,
  name: string,
): void {
  writeCookie(response, config, name, '', { sameSite: 'lax', maxAge: 0 });
}
