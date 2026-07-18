import { describe, expect, it, jest } from '@jest/globals';

import {
  createWorkshopPreviewMaintenanceRelay,
  resolveWorkshopPreviewMaintenanceRelayConfiguration,
  WorkshopPreviewMaintenanceRelayError,
} from './preview-relay';

const previewOrigin = 'https://preview.workshop.daoyuan.mayuworld.com';
const previewMaintenanceSecret = 'cHJldmlldy1tYWludGVuYW5jZS1zZWNyZXQ';
const cronSecret = 'cHJvZHVjdGlvbi1jcm9uLXNlY3JldA';
const protectionBypassSecret = 'vercel:preview+bypass.token';
const endpointUrl = `${previewOrigin}/workshop/api/internal/maintenance/assets`;
const localExecution = Object.freeze({
  expiry: {
    batchesRun: 1,
    claimedCount: 3,
    completedCount: 3,
    failedCount: 0,
    hasMore: false,
  },
  garbageCollection: {
    batchesRun: 1,
    claimedCount: 2,
    completedCount: 2,
    failedCount: 0,
    hasMore: false,
  },
});

function environment(
  overrides: Readonly<Record<string, string | undefined>> = {},
): Readonly<Record<string, string | undefined>> {
  return {
    WORKSHOP_PREVIEW_MAINTENANCE_ORIGIN: previewOrigin,
    DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewMaintenanceSecret,
    DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: protectionBypassSecret,
    CRON_SECRET: cronSecret,
    VERCEL_ENV: 'production',
    ...overrides,
  };
}

function previewResponse(): Response {
  return Response.json({
    schemaVersion: 1,
    data: {
      environment: 'preview',
      local: localExecution,
      relayedPreview: null,
    },
  });
}

describe('Workshop Preview maintenance relay', () => {
  it('resolves only a stable origin, canonical auth secrets and opaque bypass', () => {
    expect(resolveWorkshopPreviewMaintenanceRelayConfiguration(environment())).toEqual({
      endpointUrl,
      maintenanceSecret: previewMaintenanceSecret,
      protectionBypassSecret,
    });

    for (const origin of [
      undefined,
      'https://another-preview.example',
      'http://preview.workshop.daoyuan.mayuworld.com',
      'https://user:secret@preview.workshop.daoyuan.mayuworld.com',
      'https://preview.workshop.daoyuan.mayuworld.com/workshop',
      'https://preview.workshop.daoyuan.mayuworld.com?target=production',
      'https://preview.workshop.daoyuan.mayuworld.com#fragment',
      'https://preview.workshop.daoyuan.mayuworld.com:8443',
      'https://localhost',
      'https://127.0.0.1',
    ]) {
      expect(() => resolveWorkshopPreviewMaintenanceRelayConfiguration(environment({
        WORKSHOP_PREVIEW_MAINTENANCE_ORIGIN: origin,
      }))).toThrow(WorkshopPreviewMaintenanceRelayError);
    }
    for (const secret of [undefined, '', 'too-short', 'not+base64url+secret']) {
      expect(() => resolveWorkshopPreviewMaintenanceRelayConfiguration(environment({
        DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: secret,
      }))).toThrow(WorkshopPreviewMaintenanceRelayError);
    }
    for (const overrides of [
      { VERCEL_ENV: 'preview' },
      { DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: undefined },
      { DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: 'contains\ncontrol-byte' },
      { CRON_SECRET: previewMaintenanceSecret },
      { DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: previewMaintenanceSecret },
      {
        DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: cronSecret,
      },
    ]) {
      expect(() => resolveWorkshopPreviewMaintenanceRelayConfiguration(
        environment(overrides),
      )).toThrow(WorkshopPreviewMaintenanceRelayError);
    }
  });

  it('uses a bounded no-redirect GET with isolated auth and protection bypass', async () => {
    const fetchImplementation = jest.fn(async (
      input: Parameters<typeof fetch>[0],
      init?: Parameters<typeof fetch>[1],
    ) => {
      expect(input).toBe(endpointUrl);
      expect(init).toMatchObject({
        method: 'GET',
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
      });
      expect(init?.body).toBeUndefined();
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      const headers = new Headers(init?.headers);
      expect(headers.get('authorization')).toBe(`Bearer ${previewMaintenanceSecret}`);
      expect(headers.get('x-vercel-protection-bypass')).toBe(protectionBypassSecret);
      return previewResponse();
    }) as typeof fetch;
    const relay = createWorkshopPreviewMaintenanceRelay({
      environment: environment(),
      fetchImplementation,
    });

    await expect(relay()).resolves.toEqual(localExecution);
    expect(fetchImplementation).toHaveBeenCalledTimes(1);
  });

  it('rejects redirects, oversized bodies and non-Preview recursive summaries', async () => {
    const cases = [
      Response.redirect('https://attacker.example/maintenance', 307),
      new Response(JSON.stringify({ payload: 'x'.repeat(33 * 1_024) }), {
        headers: { 'Content-Type': 'application/json' },
      }),
      Response.json({
        schemaVersion: 1,
        data: {
          environment: 'production',
          local: localExecution,
          relayedPreview: localExecution,
        },
      }),
    ];

    for (const response of cases) {
      const relay = createWorkshopPreviewMaintenanceRelay({
        environment: environment(),
        fetchImplementation: (async () => response) as typeof fetch,
      });
      await expect(relay()).rejects.toEqual(expect.objectContaining({
        code: 'WORKSHOP_PREVIEW_MAINTENANCE_RELAY_FAILED',
      }));
    }
  });

  it('does not expose upstream response details or configuration values', async () => {
    const leaked = `upstream leaked ${previewMaintenanceSecret} from ${previewOrigin}`;
    const relay = createWorkshopPreviewMaintenanceRelay({
      environment: environment(),
      fetchImplementation: (async () => new Response(leaked, {
        status: 503,
        headers: { 'Content-Type': 'text/plain' },
      })) as typeof fetch,
    });

    let error: unknown;
    try {
      await relay();
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(WorkshopPreviewMaintenanceRelayError);
    expect((error as Error).message).not.toContain(previewMaintenanceSecret);
    expect((error as Error).message).not.toContain(previewOrigin);
    expect((error as Error).message).not.toContain(leaked);
  });

  it('normalizes upstream body stream failures to the safe relay error', async () => {
    const leaked = `stream failed with ${previewMaintenanceSecret}`;
    const response = new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error(leaked));
      },
    }), { headers: { 'Content-Type': 'application/json' } });
    const relay = createWorkshopPreviewMaintenanceRelay({
      environment: environment(),
      fetchImplementation: (async () => response) as typeof fetch,
    });

    await expect(relay()).rejects.toEqual(expect.objectContaining({
      code: 'WORKSHOP_PREVIEW_MAINTENANCE_RELAY_FAILED',
      message: 'Workshop Preview asset maintenance relay failed',
    }));
  });
});
