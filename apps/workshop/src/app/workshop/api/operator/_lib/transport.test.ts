import { afterEach, describe, expect, it, vi } from 'vitest';

import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { authorizeWorkshopOperatorRequest } from './transport';

const operatorToken = 'b3BlcmF0b3ItdG9rZW4tZm9yLXByZXZpZXctMDEyMzQ1Njc4OQ';
const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';

function previewEnvironment(
  overrides: Readonly<Record<string, string | undefined>> = {},
) {
  return {
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    DAOYUAN_ENVIRONMENT: 'preview',
    DAOYUAN_WORKSHOP_OPERATOR_TOKEN: operatorToken,
    DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: profileId,
    ...overrides,
  };
}

function request(authorization = `Bearer ${operatorToken}`, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  if (authorization) headers.set('authorization', authorization);
  return new Request('https://workshop.example/workshop/api/operator/whoami', { ...init, headers });
}

describe('Workshop operator authentication', () => {
  afterEach(() => installWorkshopFailureReporter(() => undefined));

  it('admits only the exact Bearer token of a fully configured, separately keyed operator', () => {
    expect(authorizeWorkshopOperatorRequest(request(), previewEnvironment(), 'GET')).toEqual({
      ok: true,
      executionEnvironment: 'preview',
      profileId,
    });
    for (const unauthorized of [
      request(''),
      request(`bearer ${operatorToken}`),
      request(`Bearer ${operatorToken} extra`),
      request(`Bearer ${'x'.repeat(operatorToken.length)}`),
      request('', { headers: { cookie: 'daoyuan.session=admin' } }),
    ]) {
      expect(authorizeWorkshopOperatorRequest(unauthorized, previewEnvironment(), 'GET'))
        .toEqual({ ok: false, code: 'UNAUTHORIZED', status: 401 });
    }
    expect(authorizeWorkshopOperatorRequest(request(undefined, { method: 'POST', body: '{}' }), previewEnvironment(), 'GET'))
      .toEqual({ ok: false, code: 'INVALID_REQUEST', status: 400 });
  });

  it('stays invisible without a usable configuration, and reports one that is present but unusable', () => {
    const reporter = vi.fn();
    installWorkshopFailureReporter(reporter);
    for (const environment of [
      previewEnvironment({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' }),
      previewEnvironment({ DAOYUAN_WORKSHOP_OPERATOR_TOKEN: undefined, DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: undefined }),
      previewEnvironment({ DAOYUAN_ENVIRONMENT: 'staging' }),
      previewEnvironment({ DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'c2hvcnQ' }),
      previewEnvironment({ CRON_SECRET: operatorToken }),
    ]) {
      expect(authorizeWorkshopOperatorRequest(request(), environment, 'GET'))
        .toEqual({ ok: false, code: 'NOT_FOUND', status: 404 });
    }
    // A disabled zone or credential is silent, and one reason is reported once per window.
    expect(reporter.mock.calls.map(([error]) => (error as { reason: string }).reason)).toEqual(['environment_invalid', 'credential_malformed', 'secret_shared']);
  });
});
