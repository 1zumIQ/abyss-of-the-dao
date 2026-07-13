import 'server-only';

import type { NextResponse } from 'next/server';
import type { AuthSessionRuntimeConfig } from './config';
import { AUTH_SESSION_TTL_SECONDS } from './session';

type CookieResponse = Pick<NextResponse, 'cookies'>;

export function setPrimarySessionCookie(
  response: CookieResponse,
  token: string,
  config: AuthSessionRuntimeConfig,
): void {
  response.cookies.set({
    name: config.primaryCookieName,
    value: token,
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: config.secureCookies ? 'none' : 'lax',
    path: '/',
    maxAge: AUTH_SESSION_TTL_SECONDS,
  });
}

export function setEmbedSessionCookie(
  response: CookieResponse,
  token: string,
  config: AuthSessionRuntimeConfig,
): void {
  response.cookies.set({
    name: config.embedCookieName,
    value: token,
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: config.secureCookies ? 'none' : 'lax',
    partitioned: config.secureCookies,
    path: '/',
    maxAge: AUTH_SESSION_TTL_SECONDS,
  });
}

function expireCookie(
  response: CookieResponse,
  name: string,
  config: AuthSessionRuntimeConfig,
  partitioned: boolean,
): void {
  response.cookies.set({
    name,
    value: '',
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: config.secureCookies ? 'none' : 'lax',
    partitioned: partitioned && config.secureCookies,
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });
}

export function clearSessionCookies(
  response: CookieResponse,
  config: AuthSessionRuntimeConfig,
): void {
  expireCookie(response, config.primaryCookieName, config, false);
  expireCookie(response, config.embedCookieName, config, true);
}

export function setOAuthStateCookie(
  response: CookieResponse,
  name: string,
  value: string,
  config: AuthSessionRuntimeConfig,
): void {
  response.cookies.set({
    name,
    value,
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: 'lax',
    path: '/',
    maxAge: 10 * 60,
  });
}

export function clearOAuthStateCookie(
  response: CookieResponse,
  name: string,
  config: AuthSessionRuntimeConfig,
): void {
  response.cookies.set({
    name,
    value: '',
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });
}
