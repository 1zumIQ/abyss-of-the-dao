import { describe, expect, it } from '@jest/globals';

import {
  evaluateWorkshopBrowserMutation,
  resolveWorkshopPublicSiteOrigin,
} from './browser-mutation';

const origin = 'https://daoyuan.example';
const environment = Object.freeze({ PUBLIC_SITE_ORIGIN: origin });

function requestWith(headers: HeadersInit = {}): Request {
  return new Request(`${origin}/workshop/api/example`, {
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
