import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  createWorkshopPreviewMaintenanceRelay,
  resolveWorkshopPreviewMaintenanceRelayConfiguration,
  type WorkshopPreviewMaintenanceVariable,
} from './preview-relay';

const previewOrigin = 'https://preview.workshop.daoyuan.mayuworld.com';
const previewSecret = 'cHJldmlldy1tYWludGVuYW5jZS1zZWNyZXQ';
const cronSecret = 'cHJvZHVjdGlvbi1jcm9uLXNlY3JldA';
const bypassSecret = 'preview-protection-bypass-secret';
const endpointPath = '/workshop/api/internal/maintenance/example';

class TestRelayError extends Error {
  constructor(readonly variableName?: WorkshopPreviewMaintenanceVariable) {
    super('Preview relay failed');
  }
}

function createError(variableName?: WorkshopPreviewMaintenanceVariable) {
  return new TestRelayError(variableName);
}

function productionEnvironment() {
  return {
    VERCEL_ENV: 'production',
    WORKSHOP_PREVIEW_MAINTENANCE_ORIGIN: previewOrigin,
    DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewSecret,
    DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET: bypassSecret,
    CRON_SECRET: cronSecret,
  } as const;
}

describe('Workshop Preview maintenance relay transport', () => {
  it('accepts only a static internal maintenance pathname', () => {
    expect(resolveWorkshopPreviewMaintenanceRelayConfiguration(
      productionEnvironment(),
      endpointPath,
      createError,
    )).toEqual({
      endpointUrl: `${previewOrigin}${endpointPath}`,
      maintenanceSecret: previewSecret,
      protectionBypassSecret: bypassSecret,
    });

    for (const path of [
      'https://attacker.example/maintenance',
      '/workshop/api/internal/maintenance/example?target=production',
      '/workshop/api/internal/maintenance/example#fragment',
      '/workshop/api/internal/maintenance/../assets',
      '/workshop/api/internal/maintenance/',
    ]) {
      expect(() => resolveWorkshopPreviewMaintenanceRelayConfiguration(
        productionEnvironment(),
        path,
        createError,
      )).toThrow(TestRelayError);
    }
  });

  it('keeps Production-only configuration resolution lazy until execution', async () => {
    const fetchImplementation = vi.fn<typeof fetch>();
    const relay = createWorkshopPreviewMaintenanceRelay({
      endpointPath,
      environment: { VERCEL_ENV: 'preview' },
      fetchImplementation,
      createError,
      responseSchema: z.literal('preview'),
      projectPreviewExecution: (response) => response,
    });

    expect(relay).toEqual(expect.any(Function));
    await expect(relay()).rejects.toEqual(expect.objectContaining({
      variableName: 'VERCEL_ENV',
    }));
    expect(fetchImplementation).not.toHaveBeenCalled();
  });
});
