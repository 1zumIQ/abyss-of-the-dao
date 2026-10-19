import { afterEach, describe, expect, it, vi } from 'vitest';

import { WorkshopAuthoringError } from '@/modules/authoring/domain/contracts';
import type { WorkshopAuthoringRequestService } from '@/modules/authoring/server/request-service';
import type { SanitizedWorkshopFailure } from '@/platform/observability';
import { reportWorkshopServerFailure } from '@/platform/observability/server';
import { installWorkshopFailureReporter } from '@/platform/observability/server/reporter';

import { createWorkshopAuthoringHttpHandlers } from './authoring-handlers';

const origin = 'https://daoyuan.example';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: origin,
});
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abc';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789ac5';

function requestWith(method: string, pathname: string, body: unknown): Request {
  return new Request(`${origin}${pathname}`, {
    method,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Origin: origin,
      'Sec-Fetch-Site': 'same-origin',
    },
    body: JSON.stringify(body),
  });
}

function parameters(values: Readonly<Record<string, string>>) {
  return Promise.resolve(values);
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

afterEach(() => installWorkshopFailureReporter(() => undefined));

describe('Workshop authoring HTTP handlers', () => {
  it('correlates a service initialization outage with a safe runtime phase', async () => {
    const reports: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      if (report) reports.push(report);
      return report;
    });
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService: () => { throw new Error('private runtime configuration'); },
      environment,
    });

    const response = await handlers.deleteUnpublishedPackage(requestWith(
      'DELETE', `/workshop/api/authoring/packages/${packageRecordId}`,
      { schemaVersion: 1, data: {} },
    ), parameters({ packageRecordId }));

    expect(response.status).toBe(503);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      operation: 'delete_unpublished_package',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      error: { phase: 'runtime_initialization', classification: 'unknown' },
    });
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
    expect(JSON.stringify(reports)).not.toContain('private runtime configuration');
    await expect(response.text()).resolves.not.toContain('private runtime configuration');
  });

  it('checks the exact zone flag before body, service, session, or database work', async () => {
    const getRequestService = vi.fn<() => WorkshopAuthoringRequestService>();
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService,
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE',
        PUBLIC_SITE_ORIGIN: origin,
      },
    });
    const request = requestWith(
      'POST',
      `/workshop/api/authoring/packages/${packageRecordId}/next-version`,
      { schemaVersion: 1, data: { clientRequestId } },
    );

    const response = await handlers.createNextVersion(request, parameters({ packageRecordId }));

    expect(response.status).toBe(404);
    expect(request.bodyUsed).toBe(false);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it('assembles the next-version command from its package path locator', async () => {
    const createNextVersionDraft = vi.fn<
      WorkshopAuthoringRequestService['createNextVersionDraft']
    >(async () => ({
      packageRecordId,
      packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      workItemId: '01890d57-02d8-7cc1-98a1-123456789ac0',
      draftId,
      revision: 0,
      baseReleaseId: '01890d57-02d8-7cc1-98a1-123456789ac4',
      baseVersion: '1.0.0',
    }));
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService: () => serviceWith({ createNextVersionDraft }),
      environment,
    });
    const request = requestWith(
      'POST',
      `/workshop/api/authoring/packages/${packageRecordId}/next-version`,
      { schemaVersion: 1, data: { clientRequestId } },
    );

    const response = await handlers.createNextVersion(request, parameters({ packageRecordId }));

    expect(response.status).toBe(201);
    expect(createNextVersionDraft).toHaveBeenCalledWith(
      request,
      { schemaVersion: 1, data: { clientRequestId, packageRecordId } },
      environment,
    );
  });

  it('passes relation CAS data and maps stale writes to 409', async () => {
    const updateRelations = vi.fn<WorkshopAuthoringRequestService['updateRelations']>(
      async () => {
        throw new WorkshopAuthoringError('DRAFT_REVISION_CONFLICT', 'private DB detail');
      },
    );
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService: () => serviceWith({ updateRelations }),
      environment,
    });
    const request = requestWith('PUT', `/workshop/api/drafts/${draftId}/relations`, {
      schemaVersion: 1,
      data: {
        expectedRevision: 2,
        dependencies: { 'dlc:daoyuan.snow': '^1.0.0' },
        conflicts: {},
      },
    });

    const response = await handlers.updateRelations(request, parameters({ draftId }));

    expect(response.status).toBe(409);
    await expect(response.text()).resolves.not.toContain('DB');
    expect(updateRelations).toHaveBeenCalledWith(
      request,
      {
        schemaVersion: 1,
        data: {
          draftId,
          expectedRevision: 2,
          dependencies: { 'dlc:daoyuan.snow': '^1.0.0' },
          conflicts: {},
        },
      },
      environment,
    );
  });

  it('rejects unknown package path parameters before requesting the service', async () => {
    const getRequestService = vi.fn<() => WorkshopAuthoringRequestService>();
    const handlers = createWorkshopAuthoringHttpHandlers({ getRequestService, environment });

    const response = await handlers.deleteUnpublishedPackage(
      requestWith(
        'DELETE',
        `/workshop/api/authoring/packages/${packageRecordId}`,
        { schemaVersion: 1, data: {} },
      ),
      parameters({ packageRecordId, unexpected: 'value' }),
    );

    expect(response.status).toBe(404);
    expect(getRequestService).not.toHaveBeenCalled();
  });
});
