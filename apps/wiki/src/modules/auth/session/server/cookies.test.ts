import { describe, expect, it } from 'vitest';
import { NextResponse } from 'next/server';
import type { AuthSessionRuntimeConfig } from '@/modules/auth/config';
import {
  clearEmbedCookieProbe,
  clearEmbedSessionCookie,
  clearOAuthStateCookie,
  clearPrimarySessionCookie,
  clearSessionCookies,
  embedCookieProbeName,
  EMBED_COOKIE_PROBE_TTL_SECONDS,
  setEmbedCookieProbe,
  setEmbedSessionCookie,
  setOAuthStateCookie,
  setPrimarySessionCookie,
} from './cookies';
import { AUTH_SESSION_TTL_SECONDS } from './session';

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

    setPrimarySessionCookie(response, 'primary-token', runtime);
    setEmbedSessionCookie(response, 'embed-token', runtime);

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

    clearSessionCookies(response, runtime);
    setOAuthStateCookie(response, oauthName, 'state-token', runtime);
    clearOAuthStateCookie(response, oauthName, runtime);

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

    clearEmbedSessionCookie(response, runtime);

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

    clearPrimarySessionCookie(response, runtime);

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

    setEmbedCookieProbe(response, challenge, runtime);

    expect(response.cookies.get(embedCookieProbeName(runtime))).toMatchObject({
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

    clearEmbedCookieProbe(response, runtime);
    expect(response.cookies.get(embedCookieProbeName(runtime))).toMatchObject({
      value: '',
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      path: '/',
      maxAge: 0,
    });
  });
});
