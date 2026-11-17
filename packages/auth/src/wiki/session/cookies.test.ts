import { describe, expect, it } from 'vitest';
import { NextResponse } from 'next/server';
import type { AuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import {
  clearAuthCookies,
  clearEmbedProbeCookie,
  clearOAuthStateCookie,
  EMBED_COOKIE_PROBE_TTL_SECONDS,
  embedProbeCookieName,
  setAuthCookie,
  setEmbedProbeCookie,
  setOAuthStateCookie,
} from './cookies';
import { AUTH_SESSION_TTL_SECONDS } from '@daoyuan/auth/session/server';

function config(secureCookies: boolean): AuthSessionRuntimeConfig {
  return {
    environment: secureCookies ? 'production' : 'development',
    sessionSecret: Buffer.alloc(32, 3),
    primaryCookieName: secureCookies ? '__Host-daoyuan-session' : 'daoyuan-session-development',
    embedCookieName: secureCookies ? '__Host-daoyuan-embed-session' : 'daoyuan-embed-session-development',
    oauthCookiePrefix: secureCookies ? '__Host-daoyuan-oauth-' : 'daoyuan-oauth-development-',
    secureCookies,
  };
}

describe('authentication cookies', () => {
  it('keeps primary and partitioned embed session attributes aligned', () => {
    const runtime = config(true);
    const response = new NextResponse();

    setAuthCookie(response, runtime, 'primary', 'primary-token');
    setAuthCookie(response, runtime, 'embed', 'embed-token');

    expect(response.cookies.get(runtime.primaryCookieName)).toMatchObject({
      value: 'primary-token',
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/',
      maxAge: AUTH_SESSION_TTL_SECONDS,
    });
    expect(response.cookies.get(runtime.primaryCookieName)).not.toHaveProperty('partitioned');
    expect(response.cookies.get(runtime.embedCookieName)).toMatchObject({
      value: 'embed-token',
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      path: '/',
      maxAge: AUTH_SESSION_TTL_SECONDS,
    });
  });

  it('uses the same attributes when expiring session and OAuth cookies', () => {
    const runtime = config(false);
    const response = new NextResponse();
    const oauthName = `${runtime.oauthCookiePrefix}state`;

    clearAuthCookies(response, runtime, 'primary', 'embed');
    setOAuthStateCookie(response, runtime, oauthName, 'state-token');
    clearOAuthStateCookie(response, runtime, oauthName);

    expect(response.cookies.get(runtime.primaryCookieName)).toMatchObject({
      value: '',
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      maxAge: 0,
    });
    expect(response.cookies.get(runtime.embedCookieName)).toMatchObject({
      value: '',
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      maxAge: 0,
    });
    expect(response.cookies.get(oauthName)).toMatchObject({
      value: '',
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      maxAge: 0,
    });
  });

  it('can retire only the partitioned embed fallback', () => {
    const runtime = config(true);
    const response = new NextResponse();

    clearAuthCookies(response, runtime, 'embed');

    expect(response.cookies.get(runtime.embedCookieName)).toMatchObject({
      value: '',
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      maxAge: 0,
    });
    expect(response.cookies.get(runtime.primaryCookieName)).toBeUndefined();
  });

  it('can retire only the primary session while preserving the embed fallback', () => {
    const runtime = config(true);
    const response = new NextResponse();

    clearAuthCookies(response, runtime, 'primary');

    expect(response.cookies.get(runtime.primaryCookieName)).toMatchObject({
      value: '',
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      maxAge: 0,
    });
    expect(response.cookies.get(runtime.primaryCookieName)).not.toHaveProperty('partitioned');
    expect(response.cookies.get(runtime.embedCookieName)).toBeUndefined();
  });

  it('uses a short identity-free partitioned probe Cookie and clears it symmetrically', () => {
    const runtime = config(true);
    const response = new NextResponse();
    const challenge = 'a'.repeat(43);

    setEmbedProbeCookie(response, runtime, challenge);

    expect(embedProbeCookieName(runtime, challenge)).toBe(`__Host-daoyuan-embed-cookie-probe-${'a'.repeat(16)}`);
    expect(response.cookies.get(embedProbeCookieName(runtime, challenge))).toMatchObject({
      value: challenge,
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      path: '/',
      maxAge: EMBED_COOKIE_PROBE_TTL_SECONDS,
    });
    expect(response.cookies.get(runtime.primaryCookieName)).toBeUndefined();
    expect(response.cookies.get(runtime.embedCookieName)).toBeUndefined();

    clearEmbedProbeCookie(response, runtime, challenge);
    expect(response.cookies.get(embedProbeCookieName(runtime, challenge))).toMatchObject({
      value: '',
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      path: '/',
      maxAge: 0,
    });
  });

  it('gives each probe challenge its own Cookie', () => {
    const runtime = config(true);
    const response = new NextResponse();
    const first = 'a'.repeat(43);
    const second = 'b'.repeat(43);

    setEmbedProbeCookie(response, runtime, first);
    setEmbedProbeCookie(response, runtime, second);
    clearEmbedProbeCookie(response, runtime, first);

    expect(embedProbeCookieName(runtime, first)).not.toBe(embedProbeCookieName(runtime, second));
    expect(response.cookies.get(embedProbeCookieName(runtime, first))).toMatchObject({ value: '', maxAge: 0 });
    expect(response.cookies.get(embedProbeCookieName(runtime, second))).toMatchObject({
      value: second,
      maxAge: EMBED_COOKIE_PROBE_TTL_SECONDS,
    });
  });
});
