import { describe, expect, it } from 'vitest';

import {
  authorizeWorkshopOperatorRequest,
  readWorkshopOperatorConfig,
} from './transport';

const operatorToken = 'b3BlcmF0b3ItdG9rZW4tZm9yLXByZXZpZXctMDEyMzQ1Njc4OQ';
const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const endpoint = 'https://workshop.example/workshop/api/operator/whoami';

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

function request(
  authorization = `Bearer ${operatorToken}`,
  options: Readonly<{
    method?: string;
    query?: string;
    headers?: HeadersInit;
    body?: string;
  }> = {},
): Request {
  const headers = new Headers(options.headers);
  if (authorization) headers.set('authorization', authorization);
  return new Request(`${endpoint}${options.query ?? ''}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body === undefined ? {} : { body: options.body }),
  });
}

describe('Workshop operator transport', () => {
  it('parses the operator configuration and keeps it apart from other machine secrets', () => {
    expect(readWorkshopOperatorConfig(previewEnvironment())).toEqual({ token: operatorToken, profileId });
    for (const environment of [
      previewEnvironment({ DAOYUAN_WORKSHOP_OPERATOR_TOKEN: undefined }),
      previewEnvironment({ DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'c2hvcnQ' }),
      previewEnvironment({ DAOYUAN_WORKSHOP_OPERATOR_TOKEN: `${operatorToken}+/` }),
      previewEnvironment({ DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: undefined }),
      previewEnvironment({ DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: 'pub_v1_admin' }),
      previewEnvironment({ DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: operatorToken }),
      previewEnvironment({ CRON_SECRET: operatorToken }),
      previewEnvironment({ DAOYUAN_PRODUCTION_READINESS_SECRET: operatorToken }),
    ]) {
      expect(readWorkshopOperatorConfig(environment)).toBeNull();
    }
  });

  it('stays invisible without the zone flag, a runtime environment or valid configuration', () => {
    for (const environment of [
      previewEnvironment({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' }),
      previewEnvironment({ DAOYUAN_ENVIRONMENT: 'staging' }),
      previewEnvironment({ DAOYUAN_WORKSHOP_OPERATOR_TOKEN: undefined }),
      previewEnvironment({ CRON_SECRET: operatorToken }),
    ]) {
      expect(authorizeWorkshopOperatorRequest(request(), environment, 'GET'))
        .toEqual({ ok: false, code: 'NOT_FOUND', status: 404 });
    }
  });

  it('authenticates only the exact Bearer token before checking the request shape', () => {
    for (const unauthorized of [
      request(''),
      request(`bearer ${operatorToken}`),
      request(`Bearer ${operatorToken} extra`),
      request(`Bearer ${'x'.repeat(operatorToken.length)}`),
      request('', { headers: { cookie: 'daoyuan.session=admin' } }),
      request('', { method: 'POST', body: '{}' }),
    ]) {
      expect(authorizeWorkshopOperatorRequest(unauthorized, previewEnvironment(), 'GET'))
        .toEqual({ ok: false, code: 'UNAUTHORIZED', status: 401 });
    }
    for (const invalid of [
      request(undefined, { query: '?profileId=other' }),
      request(undefined, { method: 'POST', body: '{}' }),
      request(undefined, { headers: { 'content-length': '1' } }),
    ]) {
      expect(authorizeWorkshopOperatorRequest(invalid, previewEnvironment(), 'GET'))
        .toEqual({ ok: false, code: 'INVALID_REQUEST', status: 400 });
    }
    expect(authorizeWorkshopOperatorRequest(request(), previewEnvironment(), 'GET')).toEqual({
      ok: true,
      executionEnvironment: 'preview',
      profileId,
    });
  });
});
