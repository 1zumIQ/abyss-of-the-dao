import { describe, expect, it, vi } from 'vitest';

import {
  formatWorkshopRegistryMaintenanceExecution,
  parseWorkshopRegistryPublishSelection,
  publishWorkshopRegistry,
  resolveWorkshopRegistryPublishConfiguration,
} from './publish-registry';

const cronSecret = Buffer.from('production-maintenance-secret').toString('base64url');
const previewSecret = Buffer.from('preview-maintenance-secret').toString('base64url');
const bypassSecret = 'preview-protection-bypass-secret';
const published = {
  initialDrain: { succeededCount: 0, recoveredCount: 0, hasMore: false },
  action: {
    kind: 'card_manifests_changed',
    requestId: '019f83f0-fc2a-7d89-b529-67e854756631',
    generation: '1',
    recovery: 'committed',
  },
} as const;

function maintenanceResponse(
  environment: 'preview' | 'production',
  relayedPreview: typeof published | null,
): Response {
  return Response.json({
    schemaVersion: 2,
    data: { environment, local: published, relayedPreview },
  });
}

describe('Workshop Registry publication CLI', () => {
  it('accepts only one explicit target', () => {
    expect(parseWorkshopRegistryPublishSelection(['cloudflare', 'preview']))
      .toEqual({ provider: 'cloudflare', target: 'preview' });
    expect(parseWorkshopRegistryPublishSelection(['vercel', 'production']))
      .toEqual({ provider: 'vercel', target: 'production' });
    for (const arguments_ of [
      [],
      ['preview'],
      ['auto', 'preview'],
      ['vercel', 'prod'],
      ['vercel', 'production', 'preview'],
    ]) {
      expect(() => parseWorkshopRegistryPublishSelection(arguments_)).toThrow(
        'requires one provider and one preview or production target',
      );
    }
  });

  it('resolves isolated Preview and Production credentials', () => {
    const environment = {
      CRON_SECRET: cronSecret,
      DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
      DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: bypassSecret,
    };
    expect(resolveWorkshopRegistryPublishConfiguration(
      'preview',
      'vercel',
      environment,
    )).toEqual({
      target: 'preview',
      provider: 'vercel',
      endpointUrl: 'https://preview.workshop.daoyuan.mayuworld.com/workshop/api/internal/maintenance/registry',
      maintenanceSecret: previewSecret,
      protectionBypassSecret: bypassSecret,
    });
    expect(resolveWorkshopRegistryPublishConfiguration(
      'production',
      'vercel',
      environment,
    )).toEqual({
      target: 'production',
      provider: 'vercel',
      endpointUrl: 'https://workshop.daoyuan.mayuworld.com/workshop/api/internal/maintenance/registry',
      maintenanceSecret: cronSecret,
      protectionBypassSecret: null,
    });
    expect(resolveWorkshopRegistryPublishConfiguration(
      'preview',
      'cloudflare',
      environment,
    )).toEqual({
      target: 'preview',
      provider: 'cloudflare',
      endpointUrl: 'https://preview.cf.daoyuan.mayuworld.com/workshop/api/internal/maintenance/registry',
      maintenanceSecret: previewSecret,
      protectionBypassSecret: null,
    });
    expect(resolveWorkshopRegistryPublishConfiguration(
      'production',
      'cloudflare',
      environment,
    )).toEqual({
      target: 'production',
      provider: 'cloudflare',
      endpointUrl: 'https://daoyuan.mayuworld.com/workshop/api/internal/maintenance/registry',
      maintenanceSecret: cronSecret,
      protectionBypassSecret: null,
    });
    expect(() => resolveWorkshopRegistryPublishConfiguration('preview', 'vercel', {
      DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
    })).toThrow('preview credentials are invalid');
  });

  it('publishes Preview with both private headers and validates its V2 response', async () => {
    const fetchImplementation = vi.fn<typeof fetch>(async () => (
      maintenanceResponse('preview', null)
    ));
    const configuration = resolveWorkshopRegistryPublishConfiguration('preview', 'vercel', {
      DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
      DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: bypassSecret,
    });

    await expect(publishWorkshopRegistry(configuration, fetchImplementation))
      .resolves.toMatchObject({ data: { environment: 'preview' } });
    expect(fetchImplementation).toHaveBeenCalledWith(configuration.endpointUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${previewSecret}`,
        'x-vercel-protection-bypass': bypassSecret,
      },
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: expect.any(AbortSignal),
    });
  });

  it('requires Production to report its Preview relay', async () => {
    const configuration = resolveWorkshopRegistryPublishConfiguration('production', 'vercel', {
      CRON_SECRET: cronSecret,
    });
    await expect(publishWorkshopRegistry(
      configuration,
      async () => maintenanceResponse('production', published),
    )).resolves.toMatchObject({ data: { relayedPreview: published } });
    await expect(publishWorkshopRegistry(
      configuration,
      async () => maintenanceResponse('production', null),
    )).rejects.toThrow('response target is invalid');
  });

  it('accepts an isolated Cloudflare Production execution without a relay', async () => {
    const configuration = resolveWorkshopRegistryPublishConfiguration(
      'production',
      'cloudflare',
      { CRON_SECRET: cronSecret },
    );
    await expect(publishWorkshopRegistry(
      configuration,
      async () => maintenanceResponse('production', null),
    )).resolves.toMatchObject({ data: { relayedPreview: null } });
  });

  it('migrates a historical V1 response through the owned CLI codec', async () => {
    const configuration = resolveWorkshopRegistryPublishConfiguration('production', 'vercel', {
      CRON_SECRET: cronSecret,
    });
    const historicalExecution = {
      initialDrain: { succeededCount: 1, recoveredCount: 0 },
      action: { kind: 'none', reason: 'descriptor_fresh' },
    } as const;

    await expect(publishWorkshopRegistry(
      configuration,
      async () => Response.json({
        schemaVersion: 1,
        data: {
          environment: 'production',
          local: historicalExecution,
          relayedPreview: historicalExecution,
        },
      }),
    )).resolves.toMatchObject({
      schemaVersion: 2,
      data: {
        local: { initialDrain: { hasMore: false } },
        relayedPreview: { initialDrain: { hasMore: false } },
      },
    });
  });

  it('rejects HTTP failures and unknown future responses', async () => {
    const configuration = resolveWorkshopRegistryPublishConfiguration('production', 'vercel', {
      CRON_SECRET: cronSecret,
    });
    await expect(publishWorkshopRegistry(
      configuration,
      async () => new Response(null, { status: 503 }),
    )).rejects.toThrow('HTTP 503');
    await expect(publishWorkshopRegistry(
      configuration,
      async () => Response.json({ schemaVersion: 3, data: {} }),
    )).rejects.toThrow('response is invalid');
  });

  it('formats publications and no-ops without credentials', () => {
    expect(formatWorkshopRegistryMaintenanceExecution('Preview', published)).toBe(
      'Preview: generation 1 (card_manifests_changed, committed)',
    );
    expect(formatWorkshopRegistryMaintenanceExecution('Production', {
      initialDrain: { succeededCount: 2, recoveredCount: 1, hasMore: false },
      action: { kind: 'none', reason: 'descriptor_fresh' },
    })).toBe(
      'Production: no publication (descriptor_fresh); drained 2 queued change(s)',
    );
    expect(formatWorkshopRegistryMaintenanceExecution('Production', {
      initialDrain: { succeededCount: 4, recoveredCount: 0, hasMore: true },
      action: { kind: 'none', reason: 'backlog_remaining' },
    })).toBe(
      'Production: no publication (backlog_remaining); drained 4 queued change(s); more queued',
    );
  });
});
