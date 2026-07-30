import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  authorizeWorkshopMaintenanceRequest,
  createPrivateWorkshopMaintenanceJsonResponse,
} from './transport';
import {
  runWorkshopMaintenanceTargets,
} from '@/platform/providers/vercel/maintenance-targets';

const cronSecret = 'cHJvZHVjdGlvbi1jcm9uLXNlY3JldA';
const previewSecret = 'cHJldmlldy1tYWludGVuYW5jZS1zZWNyZXQ';
const bypassSecret = 'preview-protection-bypass-secret';
const endpoint = 'https://workshop.example/workshop/api/internal/maintenance/test';

function productionEnvironment(
  overrides: Readonly<Record<string, string | undefined>> = {},
) {
  return {
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    VERCEL_ENV: 'production',
    CRON_SECRET: cronSecret,
    DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
    DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: bypassSecret,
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
  it('fails closed on invalid environment or overlapping secret scopes', () => {
    for (const environment of [
      productionEnvironment({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' }),
      productionEnvironment({ VERCEL_ENV: 'staging' }),
      productionEnvironment({ CRON_SECRET: 'too-short' }),
      productionEnvironment({ DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: cronSecret }),
      productionEnvironment({
        DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: previewSecret,
      }),
      {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        VERCEL_ENV: 'preview',
        DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
        CRON_SECRET: cronSecret,
      },
    ]) {
      expect(authorizeWorkshopMaintenanceRequest(
        request(),
        environment,
      )).toEqual({ ok: false, code: 'NOT_FOUND', status: 404 });
    }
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

  it('emits only schema-decoded private no-store JSON', async () => {
    const response = createPrivateWorkshopMaintenanceJsonResponse(
      z.object({ schemaVersion: z.literal(1) }),
      { schemaVersion: 1, ignored: true },
      503,
    );

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1 });
  });

  it('runs Preview only from Production and awaits both Production targets', async () => {
    const previewRelay = vi.fn(async () => 'preview');
    await expect(runWorkshopMaintenanceTargets(
      'preview',
      async () => 'local',
      previewRelay,
    )).resolves.toEqual({ local: 'local', relayedPreview: null });
    expect(previewRelay).not.toHaveBeenCalled();

    let releaseLocal: (() => void) | undefined;
    const localGate = new Promise<void>((resolve) => {
      releaseLocal = resolve;
    });
    const execution = runWorkshopMaintenanceTargets(
      'production',
      async () => {
        await localGate;
        return 'local';
      },
      () => {
        throw new Error('relay failed');
      },
    );
    let settled = false;
    void execution.then(
      () => { settled = true; },
      () => { settled = true; },
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);
    releaseLocal?.();
    await expect(execution).rejects.toThrow('Workshop maintenance targets did not complete');
  });
});
