import { describe, expect, it } from 'vitest';

import { resolveWorkshopPublicSiteOrigin } from '@/platform/runtime-environment';
import {
  evaluateWorkshopBrowserMutation,
} from './browser-mutation';

const origin = 'https://daoyuan.example';
const environment = Object.freeze({ PUBLIC_SITE_ORIGIN: origin });

function requestWith(
  headers: HeadersInit = {},
  requestOrigin: string = origin,
): Request {
  return new Request(`${requestOrigin}/workshop/api/example`, {
    method: 'POST',
    headers,
  });
}

describe('Workshop browser mutation guard', () => {
  it('accepts only the exact configured Origin and optional same-origin fetch metadata', () => {
    expect(evaluateWorkshopBrowserMutation(requestWith({ Origin: origin }), environment))
      .toEqual({ ok: true });
    expect(evaluateWorkshopBrowserMutation(requestWith({
      Origin: origin,
      'Sec-Fetch-Site': 'same-origin',
    }), environment)).toEqual({ ok: true });

    for (const candidate of [
      undefined,
      'null',
      'https://foreign.example',
      `${origin}/path`,
      `${origin}?query=1`,
      `${origin}, https://foreign.example`,
    ]) {
      const headers: HeadersInit = candidate === undefined ? {} : { Origin: candidate };
      expect(evaluateWorkshopBrowserMutation(requestWith(headers), environment))
        .toEqual({ ok: false, reason: 'ORIGIN_FORBIDDEN' });
    }
  });

  it.each(['same-site', 'cross-site', 'none', 'SAME-ORIGIN'])(
    'rejects Sec-Fetch-Site=%s',
    (fetchSite) => {
      expect(evaluateWorkshopBrowserMutation(requestWith({
        Origin: origin,
        'Sec-Fetch-Site': fetchSite,
      }), environment)).toEqual({ ok: false, reason: 'FETCH_SITE_FORBIDDEN' });
    },
  );

  it('accepts exact Workshop direct origins in development', () => {
    const developmentEnvironment = {
      PUBLIC_SITE_ORIGIN: 'http://127.0.0.1:3000',
      VERCEL_ENV: 'development',
    };

    for (const directOrigin of [
      'http://127.0.0.1:3001',
      'http://localhost:3001',
    ]) {
      expect(evaluateWorkshopBrowserMutation(
        requestWith({
          Origin: directOrigin,
          'Sec-Fetch-Site': 'same-origin',
        }, directOrigin),
        developmentEnvironment,
      )).toEqual({ ok: true });
    }
  });

  it('moves the accepted Workshop direct origins with the development port offset', () => {
    const shiftedEnvironment = {
      PUBLIC_SITE_ORIGIN: 'http://127.0.0.1:3000',
      VERCEL_ENV: 'development',
      DAOYUAN_DEV_PORT_OFFSET: '1000',
    };

    for (const directOrigin of [
      'http://127.0.0.1:4001',
      'http://localhost:4001',
    ]) {
      expect(evaluateWorkshopBrowserMutation(
        requestWith({
          Origin: directOrigin,
          'Sec-Fetch-Site': 'same-origin',
        }, directOrigin),
        shiftedEnvironment,
      )).toEqual({ ok: true });
    }

    expect(evaluateWorkshopBrowserMutation(
      requestWith({
        Origin: 'http://127.0.0.1:3001',
        'Sec-Fetch-Site': 'same-origin',
      }, 'http://127.0.0.1:3001'),
      shiftedEnvironment,
    )).toEqual({ ok: false, reason: 'ORIGIN_FORBIDDEN' });
    expect(evaluateWorkshopBrowserMutation(
      requestWith({
        Origin: 'http://localhost:3001',
        'Sec-Fetch-Site': 'same-origin',
      }, 'http://localhost:3001'),
      shiftedEnvironment,
    )).toEqual({ ok: false, reason: 'ORIGIN_FORBIDDEN' });
  });

  it('fails closed for a malformed development port offset', () => {
    const directOrigin = 'http://127.0.0.1:3001';
    for (const offset of ['not-a-number', '-1', '1.5', '70000']) {
      expect(evaluateWorkshopBrowserMutation(
        requestWith({
          Origin: directOrigin,
          'Sec-Fetch-Site': 'same-origin',
        }, directOrigin),
        {
          PUBLIC_SITE_ORIGIN: 'http://127.0.0.1:3000',
          VERCEL_ENV: 'development',
          DAOYUAN_DEV_PORT_OFFSET: offset,
        },
      )).toEqual({ ok: false, reason: 'ORIGIN_FORBIDDEN' });
    }
  });

  it('accepts an HTTPS self-origin in Preview', () => {
    const directOrigin = 'https://workshop-feature.example';
    expect(evaluateWorkshopBrowserMutation(
      requestWith({
        Origin: directOrigin,
        'Sec-Fetch-Site': 'same-origin',
      }, directOrigin),
      {
        PUBLIC_SITE_ORIGIN: 'https://preview.example',
        VERCEL_ENV: 'preview',
      },
    )).toEqual({ ok: true });
  });

  it.each([
    ['production self-origin', 'https://workshop.example', 'production'],
    ['Preview HTTP self-origin', 'http://127.0.0.1:3001', 'preview'],
    ['another development port', 'http://127.0.0.1:3999', 'development'],
  ] as const)('rejects %s', (_label, directOrigin, runtimeEnvironment) => {
    expect(evaluateWorkshopBrowserMutation(
      requestWith({ Origin: directOrigin }, directOrigin),
      {
        PUBLIC_SITE_ORIGIN: 'https://preview.example',
        VERCEL_ENV: runtimeEnvironment,
      },
    )).toEqual({ ok: false, reason: 'ORIGIN_FORBIDDEN' });
  });

  it('rejects direct origins when runtime environment variables conflict', () => {
    const directOrigin = 'https://workshop-feature.example';
    expect(evaluateWorkshopBrowserMutation(
      requestWith({ Origin: directOrigin }, directOrigin),
      {
        DAOYUAN_ENVIRONMENT: 'preview',
        PUBLIC_SITE_ORIGIN: 'https://preview.example',
        VERCEL_ENV: 'production',
      },
    )).toEqual({ ok: false, reason: 'ORIGIN_FORBIDDEN' });
  });

  it('accepts canonical HTTPS origins and loopback HTTP origins only', () => {
    expect(resolveWorkshopPublicSiteOrigin({ PUBLIC_SITE_ORIGIN: origin })).toBe(origin);
    expect(resolveWorkshopPublicSiteOrigin({ PUBLIC_SITE_ORIGIN: 'http://localhost:3000' }))
      .toBe('http://localhost:3000');
    expect(resolveWorkshopPublicSiteOrigin({ PUBLIC_SITE_ORIGIN: 'http://127.0.0.1:3000' }))
      .toBe('http://127.0.0.1:3000');
    expect(resolveWorkshopPublicSiteOrigin({ PUBLIC_SITE_ORIGIN: 'http://[::1]:3000' }))
      .toBe('http://[::1]:3000');
  });

  it.each([
    undefined,
    '',
    ` ${origin}`,
    `${origin}/`,
    `${origin}/path`,
    `${origin}?query=1`,
    `${origin}#fragment`,
    'https://user:password@daoyuan.example',
    'http://daoyuan.example',
    'not a URL',
  ])('fails closed for invalid PUBLIC_SITE_ORIGIN=%s', (publicSiteOrigin) => {
    expect(evaluateWorkshopBrowserMutation(
      requestWith({ Origin: origin }),
      { PUBLIC_SITE_ORIGIN: publicSiteOrigin },
    )).toEqual({ ok: false, reason: 'CONFIGURATION_INVALID' });
  });
});
