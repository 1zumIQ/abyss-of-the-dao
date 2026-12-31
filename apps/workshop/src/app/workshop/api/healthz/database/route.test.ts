import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { workshopSchemaColumnsCodec } from '@daoyuan/database/workshop/schema-columns';

const withWorkshopDb = vi.hoisted(() => vi.fn());
vi.mock('@/platform/database', () => ({ withWorkshopDb }));

import { workshopRequest } from '@/app/workshop/api/_lib/__tests__/handler-http';

import { GET } from './route';

const path = '/workshop/api/healthz/database';

beforeEach(() => vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true'));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  withWorkshopDb.mockReset();
});

describe('Workshop database columns route', () => {
  it('answers the columns the database has now, uncached', async () => {
    withWorkshopDb.mockImplementation((operation) => operation({
      execute: async () => ({ rows: [{ table: 'workshop_packages', columns: ['id', 'package_id'] }] }),
    }));

    const response = await GET(workshopRequest(path));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(workshopSchemaColumnsCodec.decode(await response.json()).data)
      .toEqual({ workshop_packages: ['id', 'package_id'] });
  });

  it('answers 503 without details when the database cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    withWorkshopDb.mockRejectedValue(new Error('connection refused'));

    const response = await GET(workshopRequest(path));

    expect(response.status).toBe(503);
    await expect(response.text()).resolves.toBe('');
  });

  it('never opens the database for a disabled zone or a query', async () => {
    expect((await GET(workshopRequest(`${path}?fresh=1`))).status).toBe(400);
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'false');
    expect((await GET(workshopRequest(path))).status).toBe(404);
    expect(withWorkshopDb).not.toHaveBeenCalled();
  });
});
