import { describe, expect, it } from 'vitest';

import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import { projectWorkshopDraftAssetError } from '../../drafts/_lib/asset-http';
import { projectWorkshopAuthoringHttpError } from './http';
import { classifyWorkshopAuthoringError } from './error-presentation';

describe('authoring HTTP error classification', () => {
  it.each([
    [404, ['DRAFT_NOT_FOUND', 'ENTRY_NOT_FOUND', 'STYLE_NOT_FOUND', 'ASSET_NOT_FOUND', 'PACKAGE_NOT_FOUND']],
    [409, ['DRAFT_NOT_EDITABLE', 'DRAFT_REVISION_CONFLICT', 'ENTRY_IDENTITY_CHANGED', 'STYLE_PATH_CONFLICT', 'ASSET_PATH_CONFLICT', 'PACKAGE_RELEASE_NOT_FOUND', 'PACKAGE_WORKFLOW_ACTIVE', 'PACKAGE_ALREADY_PUBLISHED', 'PACKAGE_SLUG_CONFLICT', 'CREATE_REQUEST_CONFLICT']],
    [422, ['ENTRY_CONVERSION_INVALID', 'ENTRY_ORDER_INVALID', 'RELATION_TARGET_UNAVAILABLE', 'STYLE_ORDER_INVALID']],
    [413, ['AUTHORING_SECTION_TOO_LARGE', 'MUTABLE_DRAFT_QUOTA_EXCEEDED']],
    [503, ['DRAFT_DATA_INVALID', 'PACKAGE_RELEASE_DATA_INVALID', 'PROFILE_USAGE_NOT_FOUND']],
  ] as const)('classifies domain failures with HTTP status %i', (status, codes) => {
    for (const code of codes) {
      expect(classifyWorkshopAuthoringError(
        new WorkshopAuthoringError(code, 'private persistence detail'),
      )).toEqual({ code, status });
    }
  });

  it.each([
    ['AUTHENTICATION_REQUIRED', 'AUTHENTICATION_REQUIRED', 401],
    ['PROFILE_BANNED', 'FORBIDDEN', 403],
    ['FORBIDDEN', 'FORBIDDEN', 403],
  ] as const)('classifies the identity failure %s', (code, publicCode, status) => {
    const error = new WorkshopIdentityError(code, 'private identity detail');
    expect(classifyWorkshopAuthoringError(error)).toEqual({ code: publicCode, status });
  });
});

describe.each([
  ['authoring', projectWorkshopAuthoringHttpError],
  ['draft assets', projectWorkshopDraftAssetError],
] as const)('%s HTTP error responses', (_label, project) => {
  it('serializes the public failure without its persistence detail', async () => {
    const error = new WorkshopAuthoringError('DRAFT_REVISION_CONFLICT', 'private persistence detail');
    const { response, status } = project(error);
    const body = await response.json();

    expect(status).toBe(409);
    expect(response.status).toBe(409);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(body).toMatchObject({
      schemaVersion: 1,
      data: { code: 'DRAFT_REVISION_CONFLICT', message: expect.any(String) },
    });
    expect(JSON.stringify(body)).not.toContain(error.message);
  });

  it('keeps unexpected failures private and unavailable', async () => {
    const error = new Error('private provider detail');
    const { response, status, code } = project(error);
    expect(status).toBe(503);
    expect(code).toBe('SERVICE_UNAVAILABLE');
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.text()).not.toContain(error.message);
  });
});
