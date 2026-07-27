import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopPreviewRegistryMaintenanceRelayError,
  createWorkshopPreviewRegistryMaintenanceRelay,
  resolveWorkshopPreviewRegistryMaintenanceRelayConfiguration,
} from './preview-relay';

const origin = 'https://preview.workshop.daoyuan.mayuworld.com';
const endpoint = `${origin}/workshop/api/internal/maintenance/registry`;
const cronSecret = 'cHJvZHVjdGlvbi1jcm9uLXNlY3JldC13aXRoLWVudHJvcHk';
const previewSecret = 'cHJldmlldy1tYWludGVuYW5jZS1zZWNyZXQ';
const bypassSecret = 'preview-protection-bypass-secret';
const environment = Object.freeze({
  VERCEL_ENV: 'production',
  CRON_SECRET: cronSecret,
  WORKSHOP_PREVIEW_MAINTENANCE_ORIGIN: origin,
  DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
  DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: bypassSecret,
});

const execution = Object.freeze({
  initialDrain: { succeededCount: 0, recoveredCount: 0, hasMore: false },
  action: { kind: 'none' as const, reason: 'descriptor_fresh' as const },
});

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Workshop Preview Registry maintenance relay', () => {
  it('resolves only the fixed Preview target with separated credentials', () => {
    expect(resolveWorkshopPreviewRegistryMaintenanceRelayConfiguration(environment))
      .toEqual({
        endpointUrl: endpoint,
        maintenanceSecret: previewSecret,
        protectionBypassSecret: bypassSecret,
      });
    expect(() => resolveWorkshopPreviewRegistryMaintenanceRelayConfiguration({
      ...environment,
      DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: cronSecret,
    })).toThrow(WorkshopPreviewRegistryMaintenanceRelayError);
  });

  it('uses the bounded no-store GET transport and decodes Preview V2', async () => {
    const fetchImplementation = vi.fn<typeof fetch>(async () => jsonResponse({
      schemaVersion: 2,
      data: {
        environment: 'preview',
        local: execution,
        relayedPreview: null,
      },
    }));
    const relay = createWorkshopPreviewRegistryMaintenanceRelay({
      environment,
      fetchImplementation,
    });

    await expect(relay()).resolves.toEqual(execution);
    expect(fetchImplementation).toHaveBeenCalledWith(endpoint, expect.objectContaining({
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      headers: expect.objectContaining({
        Authorization: `Bearer ${previewSecret}`,
        'x-vercel-protection-bypass': bypassSecret,
      }),
    }));
  });

  it('migrates a historical Preview V1 response before projection', async () => {
    const relay = createWorkshopPreviewRegistryMaintenanceRelay({
      environment,
      fetchImplementation: async () => jsonResponse({
        schemaVersion: 1,
        data: {
          environment: 'preview',
          local: {
            initialDrain: { succeededCount: 0, recoveredCount: 0 },
            action: { kind: 'none', reason: 'descriptor_fresh' },
          },
          relayedPreview: null,
        },
      }),
    });

    await expect(relay()).resolves.toEqual(execution);
  });

  it.each([
    {
      schemaVersion: 3,
      data: { environment: 'preview', local: execution, relayedPreview: null },
    },
    {
      schemaVersion: 2,
      data: { environment: 'production', local: execution, relayedPreview: null },
    },
    {
      schemaVersion: 2,
      data: { environment: 'preview', local: execution, relayedPreview: execution },
    },
  ])('rejects future, cross-environment, and recursive relay payloads', async (body) => {
    const relay = createWorkshopPreviewRegistryMaintenanceRelay({
      environment,
      fetchImplementation: async () => jsonResponse(body),
    });

    await expect(relay()).rejects.toBeInstanceOf(
      WorkshopPreviewRegistryMaintenanceRelayError,
    );
  });

  it('rejects unsuccessful responses without forwarding their body', async () => {
    const relay = createWorkshopPreviewRegistryMaintenanceRelay({
      environment,
      fetchImplementation: async () => jsonResponse(
        { secret: 'private failure detail' },
        503,
      ),
    });

    await expect(relay()).rejects.toMatchObject({
      code: 'WORKSHOP_PREVIEW_REGISTRY_MAINTENANCE_RELAY_FAILED',
    });
  });
});
