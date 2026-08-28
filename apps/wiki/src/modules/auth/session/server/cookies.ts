import 'server-only';

import type { AuthSessionRuntimeConfig } from '@/modules/auth/config';
import { AUTH_SESSION_TTL_SECONDS } from './session';

export const EMBED_COOKIE_PROBE_TTL_SECONDS = 60;

type CookieDefinition = {
  name: string;
  value: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'lax' | 'none';
  partitioned?: boolean;
  path: string;
  maxAge: number;
  expires?: Date;
};

type CookieResponse = {
  cookies: {
    set(cookie: CookieDefinition): unknown;
  };
};

type AuthCookieOptions = {
  maxAge: number;
  partitioned?: boolean;
  sameSite: 'lax' | 'none';
};

function writeAuthCookie(
  response: CookieResponse,
  name: string,
  value: string,
  config: AuthSessionRuntimeConfig,
  options: AuthCookieOptions,
): void {
  const expired = options.maxAge === 0;
  response.cookies.set({
    name,
    value,
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: options.sameSite,
    ...(options.partitioned && config.secureCookies ? { partitioned: true } : {}),
    path: '/',
    maxAge: options.maxAge,
    ...(expired ? { expires: new Date(0) } : {}),
  });
}

function sessionSameSite(config: AuthSessionRuntimeConfig): AuthCookieOptions['sameSite'] {
  return config.secureCookies ? 'none' : 'lax';
}

export function setPrimarySessionCookie(
  response: CookieResponse,
  token: string,
  config: AuthSessionRuntimeConfig,
): void {
  writeAuthCookie(response, config.primaryCookieName, token, config, {
    maxAge: AUTH_SESSION_TTL_SECONDS,
    sameSite: sessionSameSite(config),
  });
}

export function setEmbedSessionCookie(
  response: CookieResponse,
  token: string,
  config: AuthSessionRuntimeConfig,
): void {
  writeAuthCookie(response, config.embedCookieName, token, config, {
    maxAge: AUTH_SESSION_TTL_SECONDS,
    partitioned: true,
    sameSite: sessionSameSite(config),
  });
}

export function embedCookieProbeName(config: AuthSessionRuntimeConfig): string {
  return config.secureCookies
    ? '__Host-daoyuan-embed-cookie-probe'
    : 'daoyuan-embed-cookie-probe-development';
}

export function setEmbedCookieProbe(
  response: CookieResponse,
  challenge: string,
  config: AuthSessionRuntimeConfig,
): void {
  writeAuthCookie(response, embedCookieProbeName(config), challenge, config, {
    maxAge: EMBED_COOKIE_PROBE_TTL_SECONDS,
    partitioned: true,
    sameSite: sessionSameSite(config),
  });
}

export function clearEmbedCookieProbe(
  response: CookieResponse,
  config: AuthSessionRuntimeConfig,
): void {
  expireCookie(
    response,
    embedCookieProbeName(config),
    config,
    true,
    sessionSameSite(config),
  );
}

function expireCookie(
  response: CookieResponse,
  name: string,
  config: AuthSessionRuntimeConfig,
  partitioned: boolean,
  sameSite: AuthCookieOptions['sameSite'],
): void {
  writeAuthCookie(response, name, '', config, {
    maxAge: 0,
    partitioned,
    sameSite,
  });
}

export function clearSessionCookies(
  response: CookieResponse,
  config: AuthSessionRuntimeConfig,
): void {
  clearPrimarySessionCookie(response, config);
  clearEmbedSessionCookie(response, config);
}

export function clearPrimarySessionCookie(
  response: CookieResponse,
  config: AuthSessionRuntimeConfig,
): void {
  expireCookie(
    response,
    config.primaryCookieName,
    config,
    false,
    sessionSameSite(config),
  );
}

export function clearEmbedSessionCookie(
  response: CookieResponse,
  config: AuthSessionRuntimeConfig,
): void {
  expireCookie(response, config.embedCookieName, config, true, sessionSameSite(config));
}

export function setOAuthStateCookie(
  response: CookieResponse,
  name: string,
  value: string,
  config: AuthSessionRuntimeConfig,
): void {
  writeAuthCookie(response, name, value, config, {
    sameSite: 'lax',
    maxAge: 10 * 60,
  });
}

export function clearOAuthStateCookie(
  response: CookieResponse,
  name: string,
  config: AuthSessionRuntimeConfig,
): void {
  expireCookie(response, name, config, false, 'lax');
}
