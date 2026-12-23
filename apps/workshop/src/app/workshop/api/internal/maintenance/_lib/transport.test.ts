import { afterEach, describe, expect, it, vi } from 'vitest';

import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import {
  authorizeWorkshopMaintenanceRequest,
} from './transport';

const cronSecret = 'cHJvZHVjdGlvbi1jcm9uLXNlY3JldA';
const previewSecret = 'cHJldmlldy1tYWludGVuYW5jZS1zZWNyZXQ';
const endpoint = 'https://workshop.example/workshop/api/internal/maintenance/test';

function productionEnvironment(
  overrides: Readonly<Record<string, string | undefined>> = {},
) {
  return {
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    DAOYUAN_ENVIRONMENT: 'production',
    CRON_SECRET: cronSecret,
    DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
    ...overrides,
  };
}

function request(
  authorization = `Bearer ${cronSecret}`,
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

describe('Workshop maintenance transport', () => {
  afterEach(() => installWorkshopFailureReporter(() => undefined));

  it('fails closed on invalid environment or overlapping secret scopes, and reports why', () => {
    const reporter = vi.fn();
    installWorkshopFailureReporter(reporter);
    for (const environment of [
      productionEnvironment({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' }),
      productionEnvironment({ DAOYUAN_ENVIRONMENT: 'development', CRON_SECRET: undefined }),
      productionEnvironment({ DAOYUAN_ENVIRONMENT: 'staging' }),
      productionEnvironment({ CRON_SECRET: 'too-short' }),
      productionEnvironment({ DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: cronSecret }),
      {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        DAOYUAN_ENVIRONMENT: 'preview',
        DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
        CRON_SECRET: cronSecret,
      },
    ]) {
      expect(authorizeWorkshopMaintenanceRequest(
        request(),
        environment,
      )).toEqual({ ok: false, code: 'NOT_FOUND', status: 404 });
    }
    // A disabled zone and local development are silent, and one reason is reported once per window.
    expect(reporter.mock.calls.map(([error]) => (error as { reason: string }).reason)).toEqual(['environment_invalid', 'secret_unavailable', 'secret_shared']);
  });

  it('classifies Bearer and request-shape failures in stable order', () => {
    for (const unauthorized of [
      request(''),
      request(`bearer ${cronSecret}`),
      request(`Bearer ${cronSecret} extra`),
      request(`Bearer ${'x'.repeat(cronSecret.length)}`),
    ]) {
      expect(authorizeWorkshopMaintenanceRequest(
        unauthorized,
        productionEnvironment(),
      )).toEqual({ ok: false, code: 'UNAUTHORIZED', status: 401 });
    }
    for (const invalid of [
      request(`Bearer ${cronSecret}`, { query: '?limit=1' }),
      request(`Bearer ${cronSecret}`, { method: 'POST', body: '{}' }),
      request(`Bearer ${cronSecret}`, { headers: { 'content-length': '1' } }),
      request(`Bearer ${cronSecret}`, { headers: { 'transfer-encoding': 'chunked' } }),
    ]) {
      expect(authorizeWorkshopMaintenanceRequest(
        invalid,
        productionEnvironment(),
      )).toEqual({ ok: false, code: 'INVALID_REQUEST', status: 400 });
    }
    expect(authorizeWorkshopMaintenanceRequest(
      request(),
      productionEnvironment(),
    )).toEqual({ ok: true, executionEnvironment: 'production' });
  });
});
