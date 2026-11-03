import { describe, expect, it, vi } from 'vitest';

import type {
  WorkshopCleanupAdministration,
} from '@daoyuan/workshop-governance/administration/server/cleanup/operations';

import { createWorkshopCleanupAdministrationHttpHandlers } from './cleanup-handlers';

const origin = 'https://daoyuan.example';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  DAOYUAN_ENVIRONMENT: 'preview',
  PUBLIC_SITE_ORIGIN: origin,
});
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac39601';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac39602';
const cleanupBatchId = '019b1022-8a8e-7a86-96e8-3d458ac39603';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac39604';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39605';

function mutationRequest(pathname: string, requestOrigin = origin): Request {
  return new Request(`${origin}${pathname}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Origin: requestOrigin,
      'Sec-Fetch-Site': 'same-origin',
    },
    body: JSON.stringify({
      schemaVersion: 1,
      data: { clientRequestId },
    }),
  });
}

function service(): WorkshopCleanupAdministration {
  return {
    listUploadCleanup: vi.fn(async () => ({ items: [], nextCursor: null })),
    listPrivateObjectCleanup: vi.fn(async () => ({ items: [], nextCursor: null })),
    listPublicationCleanup: vi.fn(async () => ({ items: [], nextCursor: null })),
    listScriptReviewReportCleanup: vi.fn(async () => ({ items: [], nextCursor: null })),
    reprocessUploadCleanup: vi.fn(async () => ({
      created: true,
      data: { result: 'reprocessing_scheduled' as const, view: null },
    })),
    reprocessPrivateObjectCleanup: vi.fn(async () => ({
      created: false,
      data: { result: 'already_scheduled' as const, view: null },
    })),
    reprocessPublicationCleanup: vi.fn(async () => ({
      created: false,
      data: { result: 'completed' as const, view: null },
    })),
    reprocessScriptReviewReportCleanup: vi.fn(async () => ({
      created: true,
      data: { result: 'reprocessing_scheduled' as const, view: null },
    })),
  };
}

function handlers(
  routeService = service(),
  overrides: Partial<
    Parameters<typeof createWorkshopCleanupAdministrationHttpHandlers>[0]
  > = {},
) {
  return {
    routeService,
    handlers: createWorkshopCleanupAdministrationHttpHandlers({
      administration: routeService,
      requirePrimarySession: async () => undefined,
      evaluateMutationRequest: () => ({ ok: true }),
      environment,
      ...overrides,
    }),
  };
}

describe('Workshop cleanup administration HTTP handlers', () => {
  it('runs the browser guard before primary-session and service calls', async () => {
    const order: string[] = [];
    const routeService = service();
    const reprocess = routeService.reprocessUploadCleanup;
    const administration = {
      ...routeService,
      reprocessUploadCleanup: vi.fn<WorkshopCleanupAdministration['reprocessUploadCleanup']>(
        (...args) => {
          order.push('service');
          return reprocess(...args);
        },
      ),
    };
    const http = createWorkshopCleanupAdministrationHttpHandlers({
      administration,
      evaluateMutationRequest: () => {
        order.push('browser');
        return { ok: true };
      },
      requirePrimarySession: async () => {
        order.push('primary');
      },
      environment,
    });
    const response = await http.reprocessUploadCleanup(
      mutationRequest(`/workshop/api/admin/uploads/${uploadIntentId}/reprocess`),
      Promise.resolve({ uploadIntentId }),
    );
    expect(response.status).toBe(201);
    expect(order).toEqual(['browser', 'primary', 'service']);

    order.length = 0;
    const denied = createWorkshopCleanupAdministrationHttpHandlers({
      administration,
      evaluateMutationRequest: () => {
        order.push('browser');
        return { ok: false, reason: 'ORIGIN_FORBIDDEN' };
      },
      requirePrimarySession: async () => {
        order.push('primary');
      },
      environment,
    });
    const deniedResponse = await denied.reprocessUploadCleanup(
      mutationRequest(
        `/workshop/api/admin/uploads/${uploadIntentId}/reprocess`,
        'https://foreign.example',
      ),
      new Promise<Record<string, string>>(() => undefined),
    );
    expect(deniedResponse.status).toBe(404);
    expect(order).toEqual(['browser']);
  });

  it('uses 201 only for a newly-created Outbox and hides transport identity', async () => {
    const { handlers: http } = handlers();
    const uploadResponse = await http.reprocessUploadCleanup(
      mutationRequest(`/workshop/api/admin/uploads/${uploadIntentId}/reprocess`),
      Promise.resolve({ uploadIntentId }),
    );
    const privateResponse = await http.reprocessPrivateObjectCleanup(
      mutationRequest(
        `/workshop/api/admin/private-objects/${privateObjectId}/reprocess`,
      ),
      Promise.resolve({ privateObjectId }),
    );
    const publicationResponse = await http.reprocessPublicationCleanup(
      mutationRequest(
        `/workshop/api/admin/publication-cleanups/${cleanupBatchId}/reprocess`,
      ),
      Promise.resolve({ cleanupBatchId }),
    );
    expect(uploadResponse.status).toBe(201);
    expect(privateResponse.status).toBe(200);
    expect(publicationResponse.status).toBe(200);
    expect(await uploadResponse.json()).toEqual({
      schemaVersion: 1,
      data: { result: 'reprocessing_scheduled', view: null },
    });
    expect(JSON.stringify(await privateResponse.json())).not.toContain('outbox');
  });

  it('decodes each list cursor without combining the lanes', async () => {
    const { handlers: http, routeService } = handlers();
    const response = await http.listUploadCleanup(new Request(
      `${origin}/workshop/api/admin/uploads?cursorPlannedAt=${
        encodeURIComponent('2026-08-16T01:00:00.000Z')
      }&cursorUploadIntentId=${uploadIntentId}`,
    ));
    expect(response.status).toBe(200);
    expect(routeService.listUploadCleanup).toHaveBeenCalledWith(
      expect.any(Request),
      {
        cursor: {
          plannedAt: '2026-08-16T01:00:00.000Z',
          uploadIntentId,
        },
        limit: 30,
      },
      environment,
    );
    expect(routeService.listPrivateObjectCleanup).not.toHaveBeenCalled();
    expect(routeService.listPublicationCleanup).not.toHaveBeenCalled();
  });

  it('serves the Script Review report lane by deleted package identity', async () => {
    const { handlers: http, routeService } = handlers();
    const listed = await http.listScriptReviewReportCleanup(new Request(
      `${origin}/workshop/api/admin/script-review-report-cleanups?cursorPlannedAt=${
        encodeURIComponent('2026-10-30T01:00:00.000Z')
      }&cursorPackageRecordId=${packageRecordId}&limit=5`,
    ));
    expect(listed.status).toBe(200);
    expect(routeService.listScriptReviewReportCleanup).toHaveBeenCalledWith(
      expect.any(Request),
      {
        cursor: { plannedAt: '2026-10-30T01:00:00.000Z', packageRecordId },
        limit: 5,
      },
      environment,
    );
    const partialCursor = await http.listScriptReviewReportCleanup(new Request(
      `${origin}/workshop/api/admin/script-review-report-cleanups?cursorPackageRecordId=${packageRecordId}`,
    ));
    expect(partialCursor.status).toBe(400);

    const reprocessed = await http.reprocessScriptReviewReportCleanup(
      mutationRequest(
        `/workshop/api/admin/script-review-report-cleanups/${packageRecordId}/reprocess`,
      ),
      Promise.resolve({ packageRecordId }),
    );
    expect(reprocessed.status).toBe(201);
    expect(routeService.reprocessScriptReviewReportCleanup).toHaveBeenCalledWith(
      expect.any(Request),
      packageRecordId,
      { schemaVersion: 1, data: { clientRequestId } },
      environment,
    );
    const unknownTarget = await http.reprocessScriptReviewReportCleanup(
      mutationRequest('/workshop/api/admin/script-review-report-cleanups/not-a-package/reprocess'),
      Promise.resolve({ packageRecordId: 'not-a-package' }),
    );
    expect(unknownTarget.status).toBe(404);
  });
});
