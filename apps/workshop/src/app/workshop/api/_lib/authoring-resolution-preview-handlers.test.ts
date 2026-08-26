import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopDraftResolutionPreviewError,
  type WorkshopDraftResolutionPreviewRequestService,
} from '@/modules/authoring/server/draft-resolution-preview';

import {
  createWorkshopAuthoringResolutionPreviewHttpHandlers,
} from './authoring-resolution-preview-handlers';

const origin = 'https://daoyuan.example';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
const readModel = Object.freeze({
  draftId,
  revision: 7,
  version: { status: 'valid' as const, value: '1.0.0' },
  resolvable: true,
  compatibleCoreVersions: ['5.2.0'],
  attempts: [{
    coreVersion: '5.2.0',
    status: 'resolved' as const,
    loadOrder: [
      { kind: 'component' as const, id: 'daoyuan.core' as const },
      {
        kind: 'package' as const,
        id: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      },
    ],
    dependencyDeclarations: [{
      declaredById: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      targetId: 'daoyuan.core',
      range: '^5.2.0',
    }],
    dependencyPath: [{
      declaredById: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      targetId: 'daoyuan.core',
      range: '^5.2.0',
    }],
  }],
});

describe('Workshop authoring resolution preview HTTP handler', () => {
  it('returns a CAS-pinned private V1 resolver read model', async () => {
    const getResolutionPreview = vi.fn<
      WorkshopDraftResolutionPreviewRequestService['getResolutionPreview']
    >(async () => readModel);
    const handlers = createWorkshopAuthoringResolutionPreviewHttpHandlers({
      getRequestService: () => ({ getResolutionPreview }),
      environment,
    });
    const request = new Request(
      `${origin}/workshop/api/drafts/${draftId}/resolution-preview`,
      { headers: { Origin: 'https://cross-origin.example' } },
    );

    const response = await handlers.getResolutionPreview(
      request,
      Promise.resolve({ draftId }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const payload = await response.json();
    expect(payload).toEqual({
      schemaVersion: 1,
      data: readModel,
    });
    expect(JSON.stringify(payload)).not.toContain('sha256');
    expect(JSON.stringify(payload)).not.toContain('blobId');
    expect(getResolutionPreview).toHaveBeenCalledWith(request, draftId, environment);
  });

  it('returns the graph and a structured issue instead of 422 for an invalid version', async () => {
    const invalidVersionReadModel = {
      ...readModel,
      version: {
        status: 'invalid' as const,
        value: '',
        code: 'VERSION_REQUIRED' as const,
        message: 'A release version is required',
      },
    };
    const handlers = createWorkshopAuthoringResolutionPreviewHttpHandlers({
      getRequestService: () => ({
        getResolutionPreview: async () => invalidVersionReadModel,
      }),
      environment,
    });
    const request = new Request(
      `${origin}/workshop/api/drafts/${draftId}/resolution-preview`,
    );

    const response = await handlers.getResolutionPreview(
      request,
      Promise.resolve({ draftId }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: {
        version: { status: 'invalid', code: 'VERSION_REQUIRED', value: '' },
        resolvable: true,
        attempts: [{ status: 'resolved' }],
      },
    });
  });

  it('fails closed before auth and hides missing or unauthorized Drafts', async () => {
    const getRequestService = vi.fn<() => WorkshopDraftResolutionPreviewRequestService>();
    const disabled = createWorkshopAuthoringResolutionPreviewHttpHandlers({
      getRequestService,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });
    const request = new Request(
      `${origin}/workshop/api/drafts/${draftId}/resolution-preview`,
    );

    const disabledResponse = await disabled.getResolutionPreview(
      request,
      Promise.resolve({ draftId }),
    );

    expect(disabledResponse.status).toBe(404);
    expect(getRequestService).not.toHaveBeenCalled();

    const hidden = createWorkshopAuthoringResolutionPreviewHttpHandlers({
      getRequestService: () => ({ getResolutionPreview: async () => null }),
      environment,
    });
    const hiddenResponse = await hidden.getResolutionPreview(
      request,
      Promise.resolve({ draftId }),
    );
    expect(hiddenResponse.status).toBe(404);
    await expect(hiddenResponse.text()).resolves.not.toContain(draftId);
  });

  it('strictly rejects query, body, and path shape without resolver work', async () => {
    const getResolutionPreview = vi.fn(async () => readModel);
    const handlers = createWorkshopAuthoringResolutionPreviewHttpHandlers({
      getRequestService: () => ({ getResolutionPreview }),
      environment,
    });

    const query = await handlers.getResolutionPreview(
      new Request(`${origin}/workshop/api/drafts/${draftId}/resolution-preview?revision=7`),
      Promise.resolve({ draftId }),
    );
    const body = await handlers.getResolutionPreview(
      new Request(`${origin}/workshop/api/drafts/${draftId}/resolution-preview`, {
        method: 'POST',
        body: '{}',
      }),
      Promise.resolve({ draftId }),
    );
    const path = await handlers.getResolutionPreview(
      new Request(`${origin}/workshop/api/drafts/not-a-draft/resolution-preview`),
      Promise.resolve({ draftId: 'not-a-draft', extra: 'hidden' }),
    );

    expect(query.status).toBe(400);
    expect(body.status).toBe(400);
    expect(path.status).toBe(404);
    expect(getResolutionPreview).not.toHaveBeenCalled();
  });

  it('separates incomplete Draft data from trusted-catalog failures', async () => {
    const request = new Request(
      `${origin}/workshop/api/drafts/${draftId}/resolution-preview`,
    );
    const responseFor = (error: Error) => (
      createWorkshopAuthoringResolutionPreviewHttpHandlers({
        getRequestService: () => ({
          getResolutionPreview: async () => { throw error; },
        }),
        environment,
      }).getResolutionPreview(request, Promise.resolve({ draftId }))
    );

    const incomplete = await responseFor(new WorkshopDraftResolutionPreviewError());
    const unavailable = await responseFor(new Error('database details'));

    expect(incomplete.status).toBe(422);
    expect(unavailable.status).toBe(503);
    await expect(incomplete.text()).resolves.not.toContain('projected');
    await expect(unavailable.text()).resolves.not.toContain('database details');
  });
});
