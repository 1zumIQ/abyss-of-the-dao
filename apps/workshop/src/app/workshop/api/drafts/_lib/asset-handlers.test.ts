import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  WorkshopAuthoringError,
  type DeletedDraftAsset,
  type RenamedDraftAsset,
} from '@/modules/authoring/domain';
import type {
  WorkshopAuthoringRequestService,
} from '@/modules/authoring/server/request-service';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import { WORKSHOP_API_JSON_MAX_BYTES } from '@/app/workshop/api/_lib/http';
import type { SanitizedWorkshopFailure } from '@/platform/observability';
import { reportWorkshopServerFailure } from '@/platform/observability/server';
import { installWorkshopFailureReporter } from '@/platform/observability/server/reporter';

import { createWorkshopDraftAssetHttpHandlers } from './asset-handlers';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abe';
const pathname = `/workshop/api/drafts/${draftId}/assets/${assetId}`;
const coverPathname = `/workshop/api/drafts/${draftId}/cover`;
const origin = 'https://daoyuan.example';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: origin,
});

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
  return new Request(`${origin}${targetPathname}`, {
    method,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Origin: origin,
    },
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
    createNextVersionDraft: unused,
    updateRelations: unused,
    renameAsset: unused,
    deleteAsset: unused,
    deleteCover: unused,
    deleteUnpublishedPackage: unused,
    ...overrides,
  };
}

async function expectExactJsonResponse(response: Response, value: unknown): Promise<void> {
  const json = JSON.stringify(value);
  expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
  expect(response.headers.get('content-length'))
    .toBe(String(new TextEncoder().encode(json).byteLength));
  await expect(response.text()).resolves.toBe(json);
}

afterEach(() => installWorkshopFailureReporter(() => undefined));

describe('Workshop draft asset HTTP handlers', () => {
  it('checks the exact zone flag before the browser mutation boundary', async () => {
    const getRequestService = vi.fn<() => WorkshopAuthoringRequestService>();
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
        message: expect.any(String),
      },
    });
  });

  it('maps invalid origin configuration to 503 before reading request input or services', async () => {
    let report: SanitizedWorkshopFailure | null = null;
    installWorkshopFailureReporter((error, context) => {
      report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      return report;
    });
    const getRequestService = vi.fn<() => WorkshopAuthoringRequestService>();
    const readParams = vi.fn();
    const handlers = createWorkshopDraftAssetHttpHandlers({
      getRequestService,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    });
    const request = new Request(`${origin}${pathname}?unexpected=1`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Origin: origin,
      },
      body: '{',
    });

    const response = await handlers.renameAsset(
      request,
      { then: readParams } as unknown as Promise<Readonly<Record<string, string>>>,
    );

    expect(response.status).toBe(503);
    expect(request.bodyUsed).toBe(false);
    expect(readParams).not.toHaveBeenCalled();
    expect(getRequestService).not.toHaveBeenCalled();
    expect(response.headers.get('X-Workshop-Failure-Id')).toMatch(/^[0-9a-f-]{36}$/u);
    expect(report).toMatchObject({
      operation: 'rename_draft_asset',
      error: { phase: 'mutation_boundary', classification: 'configuration' },
    });
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'SERVICE_UNAVAILABLE',
        message: expect.any(String),
      },
    });
  });

  it.each([
    ['missing Origin', {}],
    ['foreign Origin', { Origin: 'https://foreign.example' }],
    ['cross-site fetch metadata', {
      Origin: origin,
      'Sec-Fetch-Site': 'cross-site',
    }],
  ] as const)('rejects %s with 403 before params, query, body, or services', async (_label, headers) => {
    const getRequestService = vi.fn<() => WorkshopAuthoringRequestService>();
    const readParams = vi.fn();
    const handlers = createWorkshopDraftAssetHttpHandlers({
      getRequestService,
      environment,
    });
    const request = new Request(`${origin}${pathname}?unexpected=1`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: '{',
    });

    const response = await handlers.deleteAsset(
      request,
      { then: readParams } as unknown as Promise<Readonly<Record<string, string>>>,
    );

    expect(response.status).toBe(403);
    expect(request.bodyUsed).toBe(false);
    expect(readParams).not.toHaveBeenCalled();
    expect(getRequestService).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'FORBIDDEN',
        message: expect.any(String),
      },
    });
  });

  it('assembles a versioned PATCH command from both URL identifiers', async () => {
    const renameAsset = vi.fn<WorkshopAuthoringRequestService['renameAsset']>(
      async () => renamed,
    );
    const handlers = createWorkshopDraftAssetHttpHandlers({
      getRequestService: () => serviceWith({ renameAsset }),
      environment,
    });
    const body = {
      schemaVersion: 1 as const,
      data: {
        expectedRevision: 3,
        path: 'assets/renamed.webp',
      },
    };
    const request = requestWith('PATCH', body);

    const response = await handlers.renameAsset(request, parameters());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    await expectExactJsonResponse(response, {
      schemaVersion: 1,
      data: renamed,
    });
    expect(renameAsset).toHaveBeenCalledWith(request, {
      schemaVersion: 1,
      data: {
        draftId,
        assetId,
        expectedRevision: 3,
        path: 'assets/renamed.webp',
      },
    }, environment);
  });

  it('binds a versioned DELETE command and returns a versioned result', async () => {
    const deleteAsset = vi.fn<WorkshopAuthoringRequestService['deleteAsset']>(
      async () => deleted,
    );
    const handlers = createWorkshopDraftAssetHttpHandlers({
      getRequestService: () => serviceWith({ deleteAsset }),
      environment,
    });
    const body = {
      schemaVersion: 1 as const,
      data: { expectedRevision: 3 },
    };
    const request = requestWith('DELETE', body);

    const response = await handlers.deleteAsset(request, parameters());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: deleted,
    });
    expect(deleteAsset).toHaveBeenCalledWith(request, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    }, environment);
  });

  it('binds the dedicated cover DELETE to the draft while retaining asset identity', async () => {
    const deleteCover = vi.fn<WorkshopAuthoringRequestService['deleteCover']>(
      async () => deleted,
    );
    const handlers = createWorkshopDraftAssetHttpHandlers({
      getRequestService: () => serviceWith({ deleteCover }),
      environment,
    });
    const body = {
      schemaVersion: 1 as const,
      data: { assetId, expectedRevision: 3 },
    };
    const request = requestWith('DELETE', body, coverPathname);

    const response = await handlers.deleteCover(
      request,
      Promise.resolve({ draftId }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: deleted,
    });
    expect(deleteCover).toHaveBeenCalledWith(request, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    }, environment);
  });

  it('rejects invalid transport input and strips additive body fields', async () => {
    const renameAsset = vi.fn<WorkshopAuthoringRequestService['renameAsset']>(
      async () => renamed,
    );
    const handlers = createWorkshopDraftAssetHttpHandlers({
      getRequestService: () => serviceWith({ renameAsset }),
      environment,
    });
    const body = {
      schemaVersion: 1,
      data: {
        expectedRevision: 3,
        path: 'assets/renamed.webp',
      },
    };

    const withQuery = await handlers.renameAsset(
      requestWith('PATCH', body, `${pathname}?unexpected=1`),
      parameters(),
    );
    const invalidParams = await handlers.renameAsset(
      requestWith('PATCH', body),
      Promise.resolve({ draftId, assetId, unexpected: 'value' }),
    );
    const rejectedParams = await handlers.renameAsset(
      requestWith('PATCH', body),
      Promise.reject(new Error('private routing detail')),
    );
    const unknownBodyField = await handlers.renameAsset(
      requestWith('PATCH', { ...body, unexpected: 'value' }),
      parameters(),
    );
    const oversized = await handlers.renameAsset(
      requestWith('PATCH', {
        ...body,
        data: { ...body.data, path: `assets/${'x'.repeat(WORKSHOP_API_JSON_MAX_BYTES)}` },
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
      {
        schemaVersion: 1,
        data: { draftId, assetId, expectedRevision: 3, path: 'assets/renamed.webp' },
      },
      environment,
    );
  });

  it.each([
    ['ASSET_NOT_FOUND', 404],
    ['DRAFT_REVISION_CONFLICT', 409],
    ['ASSET_PATH_CONFLICT', 409],
    ['ASSET_REFERENCE_PARSE_FAILED', 422],
    ['AUTHORING_SECTION_TOO_LARGE', 413],
    ['MUTABLE_DRAFT_QUOTA_EXCEEDED', 413],
    ['DRAFT_DATA_INVALID', 503],
  ] as const)('maps %s to %s without leaking internal error details', async (code, status) => {
    const renameAsset = vi.fn<WorkshopAuthoringRequestService['renameAsset']>(async () => {
      throw new WorkshopAuthoringError(code, 'secret pathname and storage detail');
    });
    const handlers = createWorkshopDraftAssetHttpHandlers({
      getRequestService: () => serviceWith({ renameAsset }),
      environment,
    });

    const response = await handlers.renameAsset(requestWith('PATCH', {
      schemaVersion: 1,
      data: {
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
    const reports: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      if (report) reports.push(report);
      return report;
    });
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
      data: { expectedRevision: 3 },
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
    expect(reports.at(-1)).toMatchObject({
      operation: 'delete_draft_asset',
      error: { phase: 'response_projection', classification: 'schema_validation' },
    });
    expect(invalidResultResponse.headers.get('X-Workshop-Failure-Id')).toBe(reports.at(-1)!.failureId);
  });

  it('reports cover deletion initialization failures with the exact operation', async () => {
    let report: SanitizedWorkshopFailure | null = null;
    installWorkshopFailureReporter((error, context) => {
      report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      return report;
    });
    const handlers = createWorkshopDraftAssetHttpHandlers({
      getRequestService: () => { throw new Error('private runtime configuration'); },
      environment,
    });
    const response = await handlers.deleteCover(requestWith('DELETE', {
      schemaVersion: 1, data: { assetId, expectedRevision: 3 },
    }, coverPathname), Promise.resolve({ draftId }));

    expect(response.status).toBe(503);
    expect(report).toMatchObject({
      operation: 'delete_draft_cover',
      error: { phase: 'runtime_initialization', classification: 'unknown' },
    });
    expect(JSON.stringify(report)).not.toContain('private runtime configuration');
  });
});
