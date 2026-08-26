import { describe, expect, it, vi } from 'vitest';

import {
  refreshWorkshopConsumerPages,
  runWorkshopRegistryMaintenanceInRequestContext,
} from './maintenance-request';

const previewSecret = 'cHJldmlldy1pbnRlcm5hbC1tYWludGVuYW5jZS1zZWNyZXQ';
const productionSecret = 'cHJvZHVjdGlvbi1pbnRlcm5hbC1jcm9uLXNlY3JldA';

const execution = Object.freeze({
  initialDrain: { succeededCount: 1, recoveredCount: 1, hasMore: false },
  action: {
    kind: 'none' as const,
    reason: 'current' as const,
  },
});

function environment(
  target: 'development' | 'preview' | 'production',
) {
  return {
    DAOYUAN_ENVIRONMENT: target,
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    ...(target === 'preview'
      ? { DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret }
      : {}),
    ...(target === 'production'
      ? { CRON_SECRET: productionSecret }
      : {}),
  };
}

describe('Workshop Cloudflare internal maintenance requests', () => {
  it.each([
    ['preview', previewSecret],
    ['production', productionSecret],
  ] as const)('refreshes %s through the exact authenticated route', async (
    target,
    secret,
  ) => {
    const dispatch = vi.fn(async (request: Request) => {
      expect(request.method).toBe('GET');
      expect(new URL(request.url).pathname).toBe(
        '/workshop/api/internal/maintenance/consumer-cache',
      );
      expect(request.headers.get('authorization')).toBe(`Bearer ${secret}`);
      expect(request.cache).toBe('no-store');
      return new Response(null, { status: 204 });
    });

    await expect(refreshWorkshopConsumerPages(dispatch, environment(target)))
      .resolves.toBeUndefined();
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it('fails closed before dispatch in development or without scoped credentials', async () => {
    const dispatch = vi.fn(async () => new Response(null, { status: 204 }));

    await expect(refreshWorkshopConsumerPages(
      dispatch,
      environment('development'),
    )).rejects.toMatchObject({
      code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED',
    });
    await expect(refreshWorkshopConsumerPages(dispatch, {
      ...environment('preview'),
      DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: undefined,
    })).rejects.toMatchObject({
      code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED',
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('requires the exact successful consumer-cache response', async () => {
    const dispatch = vi.fn(async () => Response.json({ ok: true }));

    await expect(refreshWorkshopConsumerPages(
      dispatch,
      environment('preview'),
    )).rejects.toMatchObject({
      code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED',
    });
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it('replaces dispatch failures with the bounded maintenance error', async () => {
    await expect(refreshWorkshopConsumerPages(
      async () => {
        throw new Error('private internal dispatch failure');
      },
      environment('preview'),
    )).rejects.toEqual(expect.objectContaining({
      code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED',
      message: 'Workshop Cloudflare maintenance request failed',
    }));
  });

  it('strictly decodes the local Registry maintenance result', async () => {
    const dispatch = vi.fn(async (request: Request) => {
      expect(new URL(request.url).pathname).toBe(
        '/workshop/api/internal/maintenance/registry',
      );
      expect(request.headers.get('accept')).toBe('application/json');
      return Response.json({
        schemaVersion: 1,
        data: {
          environment: 'preview',
          local: execution,
          relayedPreview: null,
        },
      });
    });

    await expect(runWorkshopRegistryMaintenanceInRequestContext(
      dispatch,
      environment('preview'),
    )).resolves.toEqual(execution);
  });

  it.each([
    ['invalid schema', { unexpected: true }],
    ['unexpected root field', {
      schemaVersion: 1,
      unexpectedRoot: true,
      data: {
        environment: 'preview',
        local: execution,
        relayedPreview: null,
      },
    }],
    ['unexpected data field', {
      schemaVersion: 1,
      data: {
        environment: 'preview',
        local: execution,
        relayedPreview: null,
        unexpectedData: true,
      },
    }],
    ['wrong environment', {
      schemaVersion: 1,
      data: {
        environment: 'production',
        local: execution,
        relayedPreview: null,
      },
    }],
    ['unexpected relay', {
      schemaVersion: 1,
      data: {
        environment: 'preview',
        local: execution,
        relayedPreview: execution,
      },
    }],
  ])('rejects a Registry response with %s', async (_label, payload) => {
    await expect(runWorkshopRegistryMaintenanceInRequestContext(
      async () => Response.json(payload),
      environment('preview'),
    )).rejects.toMatchObject({
      code: 'WORKSHOP_CLOUDFLARE_MAINTENANCE_REQUEST_FAILED',
    });
  });
});
