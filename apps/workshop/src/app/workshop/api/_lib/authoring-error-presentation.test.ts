import { describe, expect, it } from 'vitest';

import { WorkshopAuthoringError, workshopAuthoringErrorCodeSchema } from '@/modules/authoring/domain';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import { projectWorkshopDraftAssetError } from '../drafts/_lib/asset-http';
import { projectWorkshopAuthoringHttpError } from './authoring-http';

describe('authoring HTTP error consistency', () => {
  it.each(workshopAuthoringErrorCodeSchema.options)('presents %s identically for authoring and draft assets', async (code) => {
    const error = new WorkshopAuthoringError(code, 'private persistence detail');
    const authoring = projectWorkshopAuthoringHttpError(error);
    const asset = projectWorkshopDraftAssetError(error);
    expect(asset.status).toBe(authoring.status);
    const body = await authoring.response.json();
    await expect(asset.response.json()).resolves.toEqual(body);
    expect(body.data.code).toBe(code);
    expect(body.data.message).not.toContain('private');
    if (code === 'PACKAGE_ALREADY_PUBLISHED') {
      expect(body.data.message).toContain('cannot be permanently deleted');
    }
  });

  it.each([
    ['AUTHENTICATION_REQUIRED', 401],
    ['PROFILE_BANNED', 403],
    ['FORBIDDEN', 403],
  ] as const)('preserves the identity failure status for %s', (code, status) => {
    const error = new WorkshopIdentityError(code, 'private identity detail');
    expect(projectWorkshopAuthoringHttpError(error).status).toBe(status);
    expect(projectWorkshopDraftAssetError(error).status).toBe(status);
  });

  it('keeps unexpected failures private and retains each transport fallback', async () => {
    const error = new Error('private provider detail');
    for (const project of [projectWorkshopAuthoringHttpError, projectWorkshopDraftAssetError]) {
      const { response, status, code } = project(error);
      expect(status).toBe(503);
      expect(code).toBe('SERVICE_UNAVAILABLE');
      expect(response.headers.get('cache-control')).toContain('no-store');
      expect(await response.text()).not.toContain('private');
    }
  });
});
