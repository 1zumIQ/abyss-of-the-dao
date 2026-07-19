import { describe, expect, it, jest } from '@jest/globals';

import {
  WorkshopAuthoringError,
  type DeletedDraftAsset,
  type RenamedDraftAsset,
} from '@/modules/authoring/domain';
import type { WorkshopAuthoringRequestService } from '@/modules/authoring/server';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import { WORKSHOP_API_JSON_MAX_BYTES } from '@/app/workshop/api/_lib/http';

import { createWorkshopDraftAssetHttpHandlers } from './asset-handlers';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const otherDraftId = '01890d57-02d8-7cc1-98a1-123456789abd';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abe';
const otherAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abf';
const pathname = `/workshop/api/drafts/${draftId}/assets/${assetId}`;
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });

const renamed: RenamedDraftAsset = {
  draftId,
  revision: 4,
  changed: true,
  payloadBytes: 2_048,
  assetId,
  path: 'assets/renamed.webp',
};

const deleted: DeletedDraftAsset = {
  draftId,
  revision: 4,
  changed: true,
  payloadBytes: 1_024,
  assetId,
};

function requestWith(
  method: 'PATCH' | 'DELETE',
  body: unknown,
  targetPathname = pathname,
): Request {
  return new Request(`https://daoyuan.example${targetPathname}`, {
    method,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  });
}

function parameters(
  overrides: Partial<Readonly<{ draftId: string; assetId: string }>> = {},
) {
  return Promise.resolve({ draftId, assetId, ...overrides });
}

function serviceWith(
  overrides: Partial<WorkshopAuthoringRequestService> = {},
): WorkshopAuthoringRequestService {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected Workshop authoring request operation');
  };
  return {
    createMod: unused,
    createDlc: unused,
    createNextVersionDraft: unused,
    getDraft: unused,
    listPackages: unused,
    saveDraft: unused,
    createEntry: unused,
    updateEntry: unused,
    convertEntry: unused,
    deleteEntry: unused,
    reorderEntries: unused,
    createPortraitVariant: unused,
    deletePortraitVariant: unused,
    renameAsset: unused,
    deleteAsset: unused,
    deleteUnpublishedPackage: unused,
    ...overrides,
  };
}

describe('Workshop draft asset HTTP handlers', () => {
  it('fails closed before parsing the request or resolving the authoring service', async () => {
    const getRequestService = jest.fn<() => WorkshopAuthoringRequestService>();
    const handlers = createWorkshopDraftAssetHttpHandlers({
      getRequestService,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });

    const response = await handlers.renameAsset(
      new Request(`https://daoyuan.example${pathname}`, { method: 'PATCH' }),
      parameters(),
    );

    expect(response.status).toBe(404);
    expect(getRequestService).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'NOT_FOUND',
        message: 'The requested Workshop draft asset endpoint does not exist',
      },
    });
  });

  it('binds a versioned PATCH command to both URL identifiers', async () => {
    const renameAsset = jest.fn<WorkshopAuthoringRequestService['renameAsset']>(
      async () => renamed,
    );
    const handlers = createWorkshopDraftAssetHttpHandlers({
      getRequestService: () => serviceWith({ renameAsset }),
      environment,
    });
    const command = {
      schemaVersion: 1 as const,
      data: {
        draftId,
        assetId,
        expectedRevision: 3,
        path: 'assets/renamed.webp',
      },
    };
    const request = requestWith('PATCH', command);

    const response = await handlers.renameAsset(request, parameters());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: renamed,
    });
    expect(renameAsset).toHaveBeenCalledWith(request, command, environment);

    const mismatchedDraft = await handlers.renameAsset(
      requestWith('PATCH', { ...command, data: { ...command.data, draftId: otherDraftId } }),
      parameters(),
    );
    const mismatchedAsset = await handlers.renameAsset(
      requestWith('PATCH', { ...command, data: { ...command.data, assetId: otherAssetId } }),
      parameters(),
    );
    expect(mismatchedDraft.status).toBe(400);
    expect(mismatchedAsset.status).toBe(400);
    expect(renameAsset).toHaveBeenCalledTimes(1);
  });

  it('binds a versioned DELETE command and returns a versioned result', async () => {
    const deleteAsset = jest.fn<WorkshopAuthoringRequestService['deleteAsset']>(
      async () => deleted,
    );
    const handlers = createWorkshopDraftAssetHttpHandlers({
      getRequestService: () => serviceWith({ deleteAsset }),
      environment,
    });
    const command = {
      schemaVersion: 1 as const,
      data: { draftId, assetId, expectedRevision: 3 },
    };
    const request = requestWith('DELETE', command);

    const response = await handlers.deleteAsset(request, parameters());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: deleted,
    });
    expect(deleteAsset).toHaveBeenCalledWith(request, command, environment);
  });

  it('rejects invalid transport input and strips additive body fields', async () => {
    const renameAsset = jest.fn<WorkshopAuthoringRequestService['renameAsset']>(
      async () => renamed,
    );
    const handlers = createWorkshopDraftAssetHttpHandlers({
      getRequestService: () => serviceWith({ renameAsset }),
      environment,
    });
    const command = {
      schemaVersion: 1,
      data: {
        draftId,
        assetId,
        expectedRevision: 3,
        path: 'assets/renamed.webp',
      },
    };

    const withQuery = await handlers.renameAsset(
      requestWith('PATCH', command, `${pathname}?unexpected=1`),
      parameters(),
    );
    const invalidParams = await handlers.renameAsset(
      requestWith('PATCH', command),
      Promise.resolve({ draftId, assetId, unexpected: 'value' }),
    );
    const rejectedParams = await handlers.renameAsset(
      requestWith('PATCH', command),
      Promise.reject(new Error('private routing detail')),
    );
    const unknownBodyField = await handlers.renameAsset(
      requestWith('PATCH', { ...command, unexpected: 'value' }),
      parameters(),
    );
    const oversized = await handlers.renameAsset(
      requestWith('PATCH', {
        ...command,
        data: { ...command.data, path: `assets/${'x'.repeat(WORKSHOP_API_JSON_MAX_BYTES)}` },
      }),
      parameters(),
    );

    expect(withQuery.status).toBe(400);
    expect(invalidParams.status).toBe(404);
    expect(rejectedParams.status).toBe(404);
    expect(rejectedParams.headers.get('cache-control')).toBe('private, no-store');
    await expect(rejectedParams.text()).resolves.not.toContain('private routing detail');
    expect(unknownBodyField.status).toBe(200);
    expect(oversized.status).toBe(413);
    expect(renameAsset).toHaveBeenCalledTimes(1);
    expect(renameAsset).toHaveBeenCalledWith(
      expect.any(Request),
      command,
      environment,
    );
  });

  it.each([
    ['ASSET_NOT_FOUND', 404],
    ['DRAFT_REVISION_CONFLICT', 409],
    ['ASSET_PATH_CONFLICT', 409],
    ['ASSET_REFERENCE_PARSE_FAILED', 422],
    ['MUTABLE_DRAFT_QUOTA_EXCEEDED', 413],
    ['DRAFT_DATA_INVALID', 503],
  ] as const)('maps %s to %s without leaking internal error details', async (code, status) => {
    const renameAsset = jest.fn<WorkshopAuthoringRequestService['renameAsset']>(async () => {
      throw new WorkshopAuthoringError(code, 'secret pathname and storage detail');
    });
    const handlers = createWorkshopDraftAssetHttpHandlers({
      getRequestService: () => serviceWith({ renameAsset }),
      environment,
    });

    const response = await handlers.renameAsset(requestWith('PATCH', {
      schemaVersion: 1,
      data: {
        draftId,
        assetId,
        expectedRevision: 3,
        path: 'assets/renamed.webp',
      },
    }), parameters());

    expect(response.status).toBe(status);
    const text = await response.text();
    expect(text).toContain(code);
    expect(text).not.toContain('secret');
  });

  it('maps identity failures and malformed service results to stable envelopes', async () => {
    const unauthorized = createWorkshopDraftAssetHttpHandlers({
      getRequestService: () => serviceWith({
        deleteAsset: async () => {
          throw new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private cookie detail');
        },
      }),
      environment,
    });
    const invalidResult = createWorkshopDraftAssetHttpHandlers({
      getRequestService: () => serviceWith({
        deleteAsset: async () => ({ ...deleted, revision: -1 }),
      }),
      environment,
    });
    const command = {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    };

    const unauthorizedResponse = await unauthorized.deleteAsset(
      requestWith('DELETE', command),
      parameters(),
    );
    const invalidResultResponse = await invalidResult.deleteAsset(
      requestWith('DELETE', command),
      parameters(),
    );

    expect(unauthorizedResponse.status).toBe(401);
    await expect(unauthorizedResponse.text()).resolves.not.toContain('cookie');
    expect(invalidResultResponse.status).toBe(503);
  });
});
