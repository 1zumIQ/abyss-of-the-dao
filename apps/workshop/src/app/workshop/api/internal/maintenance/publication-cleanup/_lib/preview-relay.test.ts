import { describe, expect, it, jest } from '@jest/globals';

import {
  WorkshopPublicationCleanupPreviewRelayError,
  createWorkshopPublicationCleanupPreviewRelay,
  resolveWorkshopPublicationCleanupPreviewRelayConfiguration,
} from './preview-relay';

const previewOrigin = 'https://preview.workshop.daoyuan.mayuworld.com';
const previewSecret = 'cHJldmlldy1tYWludGVuYW5jZS1zZWNyZXQ';
const cronSecret = 'cHJvZHVjdGlvbi1jcm9uLXNlY3JldA';
const bypassSecret = 'vercel:preview+bypass.token';
const endpointUrl = (
  `${previewOrigin}/workshop/api/internal/maintenance/publication-cleanup`
);
const localExecution = Object.freeze({
  batchesRun: 1,
  claimedCount: 2,
  completedCount: 2,
  failedCount: 0,
  hasMore: false,
});
function environment(
  overrides: Readonly<Record<string, string | undefined>> = {},
) {
  return {
    WORKSHOP_PREVIEW_MAINTENANCE_ORIGIN: previewOrigin,
    DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
    DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: bypassSecret,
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

describe('Workshop publication cleanup Preview relay', () => {
  it('locks relay configuration to the canonical Preview origin and distinct secrets', () => {
    expect(resolveWorkshopPublicationCleanupPreviewRelayConfiguration(environment()))
      .toEqual({
        endpointUrl,
        maintenanceSecret: previewSecret,
        protectionBypassSecret: bypassSecret,
      });

    for (const overrides of [
      { VERCEL_ENV: 'preview' },
      { WORKSHOP_PREVIEW_MAINTENANCE_ORIGIN: 'https://attacker.example' },
      { DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: 'too-short' },
      { DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: undefined },
      { CRON_SECRET: previewSecret },
    ]) {
      expect(() => resolveWorkshopPublicationCleanupPreviewRelayConfiguration(
        environment(overrides),
      )).toThrow(WorkshopPublicationCleanupPreviewRelayError);
    }
  });

  it('uses a bounded no-redirect GET with isolated Preview credentials', async () => {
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
      expect(headers.get('authorization')).toBe(`Bearer ${previewSecret}`);
      expect(headers.get('x-vercel-protection-bypass')).toBe(bypassSecret);
      return previewResponse();
    }) as typeof fetch;
    const relay = createWorkshopPublicationCleanupPreviewRelay({
      environment: environment(),
      fetchImplementation,
    });

    await expect(relay()).resolves.toEqual(localExecution);
    expect(fetchImplementation).toHaveBeenCalledTimes(1);
  });

  it('rejects redirects, oversized bodies, and recursive/non-Preview summaries', async () => {
    const responses = [
      Response.redirect('https://attacker.example/cleanup', 307),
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
    for (const response of responses) {
      const relay = createWorkshopPublicationCleanupPreviewRelay({
        environment: environment(),
        fetchImplementation: (async () => response) as typeof fetch,
      });
      await expect(relay()).rejects.toBeInstanceOf(
        WorkshopPublicationCleanupPreviewRelayError,
      );
    }
  });

  it('normalizes upstream failures without leaking response or secret values', async () => {
    const leaked = `upstream leaked ${previewSecret} at ${previewOrigin}`;
    const relay = createWorkshopPublicationCleanupPreviewRelay({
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
    expect(error).toBeInstanceOf(WorkshopPublicationCleanupPreviewRelayError);
    expect((error as Error).message).not.toContain(previewSecret);
    expect((error as Error).message).not.toContain(previewOrigin);
    expect((error as Error).message).not.toContain(leaked);
  });
});
