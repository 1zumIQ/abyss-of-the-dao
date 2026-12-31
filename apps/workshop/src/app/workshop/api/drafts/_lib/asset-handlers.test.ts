import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  WorkshopAuthoringError,
} from '@daoyuan/editor/domain/contracts';
import {
  type DeletedDraftAsset,
  type RenamedDraftAsset,
} from '@daoyuan/editor/domain/asset-mutations';
import { WorkshopIdentityError, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { WORKSHOP_API_JSON_MAX_BYTES } from '@/app/workshop/api/_lib/http';
import {
  collectFailureReports,
  crossSiteMutationHeaders,
  enabledWorkshopEnvironment as environment,
  expectExactJsonResponse,
  expectPrivateNoStore,
  expectRefusedBeforeInput,
  inexactZoneFlagEnvironment,
  jsonMutationRequest,
  unobservedParams,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

import { createWorkshopDraftAssetHttpHandlers } from './asset-handlers';

const operations = vi.hoisted(() => ({
  mutateWorkshopDraftAsset: vi.fn(),
  renameWorkshopDraftAsset: vi.fn(),
  deleteWorkshopDraftAsset: vi.fn(),
  deleteWorkshopDraftCover: vi.fn(),
}));

vi.mock('@daoyuan/editor/authoring/server/asset-mutations', () => operations);

const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abe';
const pathname = `/workshop/api/drafts/${draftId}/assets/${assetId}`;
const coverPathname = `/workshop/api/drafts/${draftId}/cover`;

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
  return jsonMutationRequest(targetPathname, body, { method });
}

const renameCommand = Object.freeze({
  schemaVersion: 1 as const,
  data: Object.freeze({
    expectedRevision: 3,
    path: 'assets/renamed.webp',
  }),
});

function parameters(
  overrides: Partial<Readonly<{ draftId: string; assetId: string }>> = {},
) {
  return Promise.resolve({ draftId, assetId, ...overrides });
}

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aaa',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = {} as WorkshopDatabaseTransaction;
const references = Object.freeze({
  sourcePath: 'assets/original.webp',
  entryContents: {},
  readme: null,
  styles: {},
});
const requestIdentity = {} as WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
const deferCleanupOutbox = vi.fn();

function handlersFor(
  handlerEnvironment: Readonly<Record<string, string | undefined>> = environment,
) {
  return createWorkshopDraftAssetHttpHandlers({
    requestIdentity,
    environment: handlerEnvironment,
    deferCleanupOutbox,
  });
}

beforeEach(() => {
  const unexpected = async () => {
    throw new Error('Unexpected Workshop asset operation');
  };
  operations.mutateWorkshopDraftAsset.mockReset().mockImplementation(
    async (_identity, _request, command, _toPath, mutate) => mutate(
      actor, transaction, command, references,
    ),
  );
  operations.renameWorkshopDraftAsset.mockReset().mockImplementation(unexpected);
  operations.deleteWorkshopDraftAsset.mockReset().mockImplementation(unexpected);
  operations.deleteWorkshopDraftCover.mockReset().mockImplementation(unexpected);
  deferCleanupOutbox.mockReset();
});

const mutationHandlerCases = [
  ['renameAsset', 'PATCH', pathname],
  ['deleteAsset', 'DELETE', pathname],
  ['deleteCover', 'DELETE', coverPathname],
] as const;

describe.each(mutationHandlerCases)('Workshop draft %s guards', (operation, method, target) => {
  it('checks the exact zone flag before the browser mutation boundary', async () => {
    const params = unobservedParams();
    const request = jsonMutationRequest(target, '{', { method });

    const response = await handlersFor(inexactZoneFlagEnvironment)[operation](request, params);

    await expectRefusedBeforeInput(response, { request, params }, 404, 'NOT_FOUND');
    expect(operations.mutateWorkshopDraftAsset).not.toHaveBeenCalled();
  });

  it.each(crossSiteMutationHeaders)(
    'rejects %s with 403 before params, query, body, or services',
    async (_label, headers) => {
      const params = unobservedParams();
      const request = jsonMutationRequest(`${target}?unexpected=1`, '{', { method, headers });

      const response = await handlersFor()[operation](request, params);

      await expectRefusedBeforeInput(response, { request, params }, 403, 'FORBIDDEN');
      expect(operations.mutateWorkshopDraftAsset).not.toHaveBeenCalled();
    },
  );
});

describe('Workshop draft asset HTTP handlers', () => {
  it('maps invalid origin configuration to 503 before reading request input or services', async () => {
    const reports = collectFailureReports();
    const params = unobservedParams();
    const handlers = handlersFor({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
    const request = jsonMutationRequest(`${pathname}?unexpected=1`, '{', { method: 'PATCH' });

    const response = await handlers.renameAsset(request, params);

    await expectRefusedBeforeInput(response, { request, params }, 503, 'SERVICE_UNAVAILABLE');
    expect(operations.mutateWorkshopDraftAsset).not.toHaveBeenCalled();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      operation: 'rename_draft_asset',
      error: { phase: 'mutation_boundary', classification: 'configuration' },
    });
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
  });

  it('assembles a versioned PATCH command from both URL identifiers', async () => {
    const renameAsset = operations.renameWorkshopDraftAsset.mockResolvedValue(renamed);
    const handlers = handlersFor();
    const request = requestWith('PATCH', renameCommand);

    const response = await handlers.renameAsset(request, parameters());

    expect(response.status).toBe(200);
    expectPrivateNoStore(response);
    await expectExactJsonResponse(response, {
      schemaVersion: 1,
      data: renamed,
    });
    expect(operations.mutateWorkshopDraftAsset).toHaveBeenCalledWith(
      requestIdentity,
      request,
      expect.objectContaining({ data: expect.objectContaining({ draftId, assetId }) }),
      'assets/renamed.webp',
      expect.any(Function),
      environment,
    );
    expect(renameAsset).toHaveBeenCalledWith(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId,
        assetId,
        expectedRevision: 3,
        path: 'assets/renamed.webp',
      },
    }, references);
  });

  it('binds a versioned DELETE command and returns a versioned result', async () => {
    const deleteAsset = operations.deleteWorkshopDraftAsset.mockResolvedValue({ response: deleted, cleanupOutboxIds: [] });
    const handlers = handlersFor();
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
    expect(operations.mutateWorkshopDraftAsset).toHaveBeenCalledWith(
      requestIdentity,
      request,
      expect.objectContaining({ data: expect.objectContaining({ draftId, assetId }) }),
      null,
      expect.any(Function),
      environment,
    );
    expect(deleteAsset).toHaveBeenCalledWith(actor, transaction, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    }, references);
  });

  it('binds the dedicated cover DELETE to the draft while retaining asset identity', async () => {
    const deleteCover = operations.deleteWorkshopDraftCover.mockResolvedValue({ response: deleted, cleanupOutboxIds: [] });
    const handlers = handlersFor();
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
    expect(operations.mutateWorkshopDraftAsset).toHaveBeenCalledWith(
      requestIdentity,
      request,
      expect.objectContaining({ data: expect.objectContaining({ draftId, assetId }) }),
      null,
      expect.any(Function),
      environment,
    );
    expect(deleteCover).toHaveBeenCalledWith(actor, transaction, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    }, references);
  });

  it.each([
    ['a query string', () => requestWith('PATCH', renameCommand, `${pathname}?unexpected=1`), parameters(), 400],
    ['an oversized body', () => requestWith('PATCH', {
      ...renameCommand,
      data: { ...renameCommand.data, path: `assets/${'x'.repeat(WORKSHOP_API_JSON_MAX_BYTES)}` },
    }), parameters(), 413],
    [
      'an unexpected route param',
      () => requestWith('PATCH', renameCommand),
      Promise.resolve({ draftId, assetId, unexpected: 'value' }),
      404,
    ],
  ] as const)('rejects %s before the rename operation', async (_label, request, params, status) => {
    const response = await handlersFor().renameAsset(request(), params);

    expect(response.status).toBe(status);
    expect(operations.renameWorkshopDraftAsset).not.toHaveBeenCalled();
  });

  it('reports rejected route params and answers a private 503 that hides their failure', async () => {
    const reports = collectFailureReports();
    const response = await handlersFor().renameAsset(
      requestWith('PATCH', renameCommand),
      Promise.reject(new Error('private routing detail')),
    );

    expect(response.status).toBe(503);
    expectPrivateNoStore(response);
    await expect(response.text()).resolves.not.toContain('private routing detail');
    expect(operations.renameWorkshopDraftAsset).not.toHaveBeenCalled();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ operation: 'rename_draft_asset' });
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
  });

  it('strips additive body fields from the rename command', async () => {
    const renameAsset = operations.renameWorkshopDraftAsset.mockResolvedValue(renamed);

    const response = await handlersFor().renameAsset(
      requestWith('PATCH', { ...renameCommand, unexpected: 'value' }),
      parameters(),
    );

    expect(response.status).toBe(200);
    expect(renameAsset).toHaveBeenCalledWith(
      actor,
      transaction,
      {
        schemaVersion: 1,
        data: { draftId, assetId, expectedRevision: 3, path: 'assets/renamed.webp' },
      },
      references,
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
    const privateMessage = 'asset-storage-detail-test-sentinel';
    operations.renameWorkshopDraftAsset.mockRejectedValue(
      new WorkshopAuthoringError(code, privateMessage),
    );
    const handlers = handlersFor();

    const response = await handlers.renameAsset(requestWith('PATCH', renameCommand), parameters());

    expect(response.status).toBe(status);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ schemaVersion: 1, data: { code } });
    expect(text).not.toContain(privateMessage);
  });

  it('maps identity failures and malformed service results to stable envelopes', async () => {
    const reports = collectFailureReports();
    const handlers = handlersFor();
    operations.deleteWorkshopDraftAsset
      .mockRejectedValueOnce(
        new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private cookie detail'),
      )
      .mockResolvedValueOnce({
        response: { ...deleted, revision: -1 },
        cleanupOutboxIds: [],
      });
    const command = {
      schemaVersion: 1,
      data: { expectedRevision: 3 },
    };

    const unauthorizedResponse = await handlers.deleteAsset(
      requestWith('DELETE', command),
      parameters(),
    );
    const invalidResultResponse = await handlers.deleteAsset(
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

  it('reports cover deletion failures with the exact operation', async () => {
    const reports = collectFailureReports();
    operations.mutateWorkshopDraftAsset.mockRejectedValue(
      new Error('private runtime configuration'),
    );
    const response = await handlersFor().deleteCover(requestWith('DELETE', {
      schemaVersion: 1, data: { assetId, expectedRevision: 3 },
    }, coverPathname), Promise.resolve({ draftId }));

    expect(response.status).toBe(503);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ operation: 'delete_draft_cover', httpStatus: 503 });
    expect(JSON.stringify(reports)).not.toContain('private runtime configuration');
    expect(deferCleanupOutbox).not.toHaveBeenCalled();
  });

  it('defers asset GC after the delete commits and returns only the browser DTO', async () => {
    const outboxId = '01890d57-02d8-7cc1-98a1-123456789ad2';
    operations.deleteWorkshopDraftAsset.mockResolvedValue({
      response: deleted,
      cleanupOutboxIds: [outboxId],
    });

    const response = await handlersFor().deleteAsset(requestWith('DELETE', {
      schemaVersion: 1,
      data: { expectedRevision: 3 },
    }), parameters());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: deleted });
    expect(deferCleanupOutbox).toHaveBeenCalledWith([outboxId], environment);
  });
});
