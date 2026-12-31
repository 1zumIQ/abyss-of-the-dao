import { afterEach, describe, expect, it, vi } from 'vitest';

import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { resolveWorkshopPublicSiteOrigin } from '@daoyuan/schema/workshop-runtime-environment';
import {
  evaluateWorkshopBrowserMutation,
  rejectHiddenWorkshopBrowserMutation,
  rejectWorkshopBrowserMutation,
} from './browser-mutation';
import { collectFailureReports } from './__tests__/handler-http';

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
      DAOYUAN_ENVIRONMENT: 'development',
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
      DAOYUAN_ENVIRONMENT: 'development',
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
          DAOYUAN_ENVIRONMENT: 'development',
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
        DAOYUAN_ENVIRONMENT: 'preview',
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
        DAOYUAN_ENVIRONMENT: runtimeEnvironment,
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

  it('treats a cookieless verified operator Bearer request as a non-browser caller', () => {
    const operatorToken = 'b3BlcmF0b3ItdG9rZW4tZm9yLXByZXZpZXctMDEyMzQ1Njc4OQ';
    const operatorEnvironment = {
      ...environment,
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      DAOYUAN_WORKSHOP_OPERATOR_TOKEN: operatorToken,
      DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: '01890d57-02d8-7cc1-98a1-123456789abc',
    };
    const operator = { Authorization: `Bearer ${operatorToken}` };

    expect(evaluateWorkshopBrowserMutation(requestWith(operator), operatorEnvironment))
      .toEqual({ ok: true });
    expect(evaluateWorkshopBrowserMutation(requestWith({
      ...operator,
      Origin: 'https://foreign.example',
      'Sec-Fetch-Site': 'cross-site',
    }), operatorEnvironment)).toEqual({ ok: true });
    // A browser carrying cookies, a wrong token or a disabled operator
    // credential keeps the ordinary browser checks.
    for (const [headers, candidateEnvironment] of [
      [{ ...operator, Cookie: 'daoyuan-session=value' }, operatorEnvironment],
      [{ Authorization: `Bearer ${'x'.repeat(operatorToken.length)}` }, operatorEnvironment],
      [operator, { ...operatorEnvironment, DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false' }],
    ] as const) {
      expect(evaluateWorkshopBrowserMutation(requestWith(headers), candidateEnvironment))
        .toEqual({ ok: false, reason: 'ORIGIN_FORBIDDEN' });
    }
  });
});

describe('Workshop browser mutation rejection policy', () => {
  afterEach(() => installWorkshopFailureReporter(() => undefined));

  function reject(request: Request, mutationEnvironment: Readonly<Record<string, string>>) {
    const reporter = vi.fn();
    installWorkshopFailureReporter(reporter);
    const response = rejectWorkshopBrowserMutation(
      request, mutationEnvironment, 'review', 'decide_submission',
      (code) => new Response(code, { status: code === 'FORBIDDEN' ? 403 : 503 }),
    );
    return { response, reporter };
  }

  it('lets an allowed request proceed without reporting a failure', () => {
    const { response, reporter } = reject(
      requestWith({ Origin: origin }),
      environment,
    );
    expect(response).toBeNull();
    expect(reporter).not.toHaveBeenCalled();
  });

  it('forbids a cross-site request without reporting a failure', async () => {
    const { response, reporter } = reject(
      requestWith({ Origin: 'https://attacker.example' }),
      environment,
    );
    expect(response?.status).toBe(403);
    expect(await response?.text()).toBe('FORBIDDEN');
    expect(reporter).not.toHaveBeenCalled();
  });

  it('reports invalid origin configuration as unavailable without its values', async () => {
    const { response, reporter } = reject(
      requestWith({ Origin: 'https://private-origin.example' }),
      { PUBLIC_SITE_ORIGIN: 'https://private-config.example/' },
    );
    expect(response?.status).toBe(503);
    expect(await response?.text()).toBe('SERVICE_UNAVAILABLE');
    expect(reporter).toHaveBeenCalledOnce();
    expect(reporter.mock.calls[0]?.[1]).toMatchObject({
      subsystem: 'review',
      operation: 'decide_submission',
      errorProjection: { phase: 'mutation_boundary', classification: 'configuration' },
    });
    expect(JSON.stringify(reporter.mock.calls[0]?.slice(0, 2)))
      .not.toMatch(/private-origin|private-config/u);
  });

  it('hides a refused origin from administration callers but keeps the configuration report', async () => {
    const reports = collectFailureReports();
    const rejectHidden = (values: Readonly<Record<string, string>>) => rejectHiddenWorkshopBrowserMutation(
      requestWith({ Origin: 'https://attacker.example' }), values, 'administration', 'set_publisher_status',
      (code) => new Response(code),
    );
    expect(await rejectHidden(environment)?.text()).toBe('NOT_FOUND');
    expect(reports).toEqual([]);
    expect(await rejectHidden({ PUBLIC_SITE_ORIGIN: 'not an origin' })?.text()).toBe('SERVICE_UNAVAILABLE');
    expect(reports).toMatchObject([{ operation: 'set_publisher_status', error: { classification: 'configuration' } }]);
  });
});
