import { describe, expect, it, vi } from 'vitest';

import type {
  WorkshopCleanupAdministration,
} from '@daoyuan/workshop-administration/server/cleanup/operations';

import {
  enabledWorkshopEnvironment,
  inexactZoneFlagEnvironment,
  jsonMutationRequest,
  unobservedParams,
  workshopRequest as request,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

import { createWorkshopCleanupAdministrationHttpHandlers } from './cleanup-handlers';

const environment = Object.freeze({
  ...enabledWorkshopEnvironment,
  DAOYUAN_ENVIRONMENT: 'preview',
});
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac39601';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac39602';
const cleanupBatchId = '019b1022-8a8e-7a86-96e8-3d458ac39603';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac39604';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39605';

function mutationRequest(pathname: string): Request {
  return jsonMutationRequest(pathname, { schemaVersion: 1, data: { clientRequestId } });
}

const uploadReprocessPath = `/workshop/api/admin/uploads/${uploadIntentId}/reprocess`;
const reportCleanupPath = '/workshop/api/admin/script-review-report-cleanups';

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

type CleanupHandlers = ReturnType<typeof createWorkshopCleanupAdministrationHttpHandlers>;
type Params = Promise<Readonly<Record<string, string>>>;

const handlerCases: readonly (readonly [
  name: string,
  request: () => Request,
  call: (http: CleanupHandlers, request: Request, params: Params) => Promise<Response>,
])[] = [
  ['listUploadCleanup', () => request('/workshop/api/admin/uploads'), (http, value) => http.listUploadCleanup(value)],
  ['listPrivateObjectCleanup', () => request('/workshop/api/admin/private-objects'), (http, value) => http.listPrivateObjectCleanup(value)],
  ['listPublicationCleanup', () => request('/workshop/api/admin/publication-cleanups'), (http, value) => http.listPublicationCleanup(value)],
  ['listScriptReviewReportCleanup', () => request(reportCleanupPath), (http, value) => http.listScriptReviewReportCleanup(value)],
  ['reprocessUploadCleanup', () => mutationRequest(uploadReprocessPath), (http, value, params) => http.reprocessUploadCleanup(value, params)],
  [
    'reprocessPrivateObjectCleanup',
    () => mutationRequest(`/workshop/api/admin/private-objects/${privateObjectId}/reprocess`),
    (http, value, params) => http.reprocessPrivateObjectCleanup(value, params),
  ],
  [
    'reprocessPublicationCleanup',
    () => mutationRequest(`/workshop/api/admin/publication-cleanups/${cleanupBatchId}/reprocess`),
    (http, value, params) => http.reprocessPublicationCleanup(value, params),
  ],
  [
    'reprocessScriptReviewReportCleanup',
    () => mutationRequest(`${reportCleanupPath}/${packageRecordId}/reprocess`),
    (http, value, params) => http.reprocessScriptReviewReportCleanup(value, params),
  ],
];

describe.each(handlerCases)('Workshop cleanup administration %s zone gate', (_name, buildRequest, call) => {
  it('fails closed before the browser guard, session, params, body, or service', async () => {
    const evaluateMutationRequest = vi.fn(() => ({ ok: true as const }));
    const requirePrimarySession = vi.fn(async () => undefined);
    const { handlers: http, routeService } = handlers(service(), {
      evaluateMutationRequest,
      requirePrimarySession,
      environment: { ...environment, ...inexactZoneFlagEnvironment },
    });
    const value = buildRequest();
    const params = unobservedParams();

    const response = await call(http, value, params);

    expect(response.status).toBe(404);
    expect(value.bodyUsed).toBe(false);
    expect(params.then).not.toHaveBeenCalled();
    expect(evaluateMutationRequest).not.toHaveBeenCalled();
    expect(requirePrimarySession).not.toHaveBeenCalled();
    expect(Object.values(routeService).every((operation) => (
      vi.mocked(operation).mock.calls.length === 0
    ))).toBe(true);
  });
});

describe('Workshop cleanup administration HTTP handlers', () => {
  function orderedHandlers(order: string[], evaluation: { ok: true } | { ok: false; reason: 'ORIGIN_FORBIDDEN' }) {
    const routeService = service();
    const reprocess = routeService.reprocessUploadCleanup;
    return createWorkshopCleanupAdministrationHttpHandlers({
      administration: {
        ...routeService,
        reprocessUploadCleanup: vi.fn<WorkshopCleanupAdministration['reprocessUploadCleanup']>(
          (...args) => {
            order.push('service');
            return reprocess(...args);
          },
        ),
      },
      evaluateMutationRequest: () => {
        order.push('browser');
        return evaluation;
      },
      requirePrimarySession: async () => {
        order.push('primary');
      },
      environment,
    });
  }

  it('runs the browser guard before primary-session and service calls', async () => {
    const order: string[] = [];

    const response = await orderedHandlers(order, { ok: true }).reprocessUploadCleanup(
      mutationRequest(uploadReprocessPath),
      Promise.resolve({ uploadIntentId }),
    );

    expect(response.status).toBe(201);
    expect(order).toEqual(['browser', 'primary', 'service']);
  });

  it('stops a refused browser mutation before the session, params, or service', async () => {
    const order: string[] = [];
    const params = unobservedParams();
    const value = mutationRequest(uploadReprocessPath);

    const deniedResponse = await orderedHandlers(order, { ok: false, reason: 'ORIGIN_FORBIDDEN' })
      .reprocessUploadCleanup(value, params);

    expect(deniedResponse.status).toBe(404);
    expect(order).toEqual(['browser']);
    expect(value.bodyUsed).toBe(false);
    expect(params.then).not.toHaveBeenCalled();
  });

  it('uses 201 only for a newly-created Outbox and hides transport identity', async () => {
    const { handlers: http } = handlers();
    const uploadResponse = await http.reprocessUploadCleanup(
      mutationRequest(uploadReprocessPath),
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
    const response = await http.listUploadCleanup(request(
      `/workshop/api/admin/uploads?cursorPlannedAt=${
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

  it('lists the Script Review report lane by deleted package identity', async () => {
    const { handlers: http, routeService } = handlers();

    const listed = await http.listScriptReviewReportCleanup(request(
      `${reportCleanupPath}?cursorPlannedAt=${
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
  });

  it('rejects a partial Script Review report cursor', async () => {
    const { handlers: http, routeService } = handlers();

    const partialCursor = await http.listScriptReviewReportCleanup(request(
      `${reportCleanupPath}?cursorPackageRecordId=${packageRecordId}`,
    ));

    expect(partialCursor.status).toBe(400);
    expect(routeService.listScriptReviewReportCleanup).not.toHaveBeenCalled();
  });

  it('reprocesses a Script Review report cleanup by its package record', async () => {
    const { handlers: http, routeService } = handlers();

    const reprocessed = await http.reprocessScriptReviewReportCleanup(
      mutationRequest(`${reportCleanupPath}/${packageRecordId}/reprocess`),
      Promise.resolve({ packageRecordId }),
    );

    expect(reprocessed.status).toBe(201);
    expect(routeService.reprocessScriptReviewReportCleanup).toHaveBeenCalledWith(
      expect.any(Request),
      packageRecordId,
      { schemaVersion: 1, data: { clientRequestId } },
      environment,
    );
  });

  it('answers 404 for an unknown Script Review report cleanup target', async () => {
    const { handlers: http, routeService } = handlers();

    const unknownTarget = await http.reprocessScriptReviewReportCleanup(
      mutationRequest(`${reportCleanupPath}/not-a-package/reprocess`),
      Promise.resolve({ packageRecordId: 'not-a-package' }),
    );

    expect(unknownTarget.status).toBe(404);
    expect(routeService.reprocessScriptReviewReportCleanup).not.toHaveBeenCalled();
  });
});
