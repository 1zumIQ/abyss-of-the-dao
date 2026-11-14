import { describe, expect, it } from 'vitest';

import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import { projectWorkshopDraftAssetError } from '../../drafts/_lib/asset-http';
import { projectWorkshopAuthoringHttpError } from './http';
import { classifyWorkshopAuthoringError } from './error-presentation';

describe('authoring HTTP error classification', () => {
  it('classifies a domain failure with the status Editor presents it with', () => {
    expect(classifyWorkshopAuthoringError(
      new WorkshopAuthoringError('UPLOAD_INTENT_EXPIRED', 'private persistence detail'),
    )).toEqual({ code: 'UPLOAD_INTENT_EXPIRED', status: 410 });
  });

  it.each([
    ['AUTHENTICATION_REQUIRED', 'AUTHENTICATION_REQUIRED', 401],
    ['PROFILE_BANNED', 'FORBIDDEN', 403],
    ['FORBIDDEN', 'FORBIDDEN', 403],
  ] as const)('classifies the identity failure %s', (code, publicCode, status) => {
    const error = new WorkshopIdentityError(code, 'private identity detail');
    expect(classifyWorkshopAuthoringError(error)).toEqual({ code: publicCode, status });
  });

  it('projects a Draft check from the error and every cause its report covers', () => {
    let reported: Error = Object.assign(new Error('rejected comparison'), {
      check: { reason: 'revision_stale', expected: { revision: 3 }, observed: { revision: 5 } },
    });
    for (let index = 0; index < REPORTED_FAILURE_LIMITS.causes; index += 1) {
      reported = new Error(`wrapper ${index}`, { cause: reported });
    }
    expect(projectWorkshopAuthoringHttpError(reported).errorProjection).toEqual({
      kind: 'WorkshopAuthoringCheck',
      reason: 'revision_stale',
      counters: { expected_revision: 3, observed_revision: 5 },
    });
    expect(projectWorkshopAuthoringHttpError(new Error('beyond', { cause: reported })).errorProjection)
      .toBeUndefined();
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
