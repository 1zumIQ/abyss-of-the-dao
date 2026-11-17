import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopProfileMutation } from '@daoyuan/workshop-governance/identity/server';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { createWorkshopAuthoringHttpHandlers } from './handlers';

const operations = vi.hoisted(() => ({
  createWorkshopNextVersionDraft: vi.fn(),
  deleteWorkshopUnpublishedPackage: vi.fn(),
}));

vi.mock('@daoyuan/editor/authoring/server/package-mutations', () => operations);

const origin = 'https://daoyuan.example';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: origin,
});
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abc';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789ac5';
const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aaa',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = {} as WorkshopDatabaseTransaction;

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

const events: string[] = [];
const withMutationActor = vi.fn();
const requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction> = {
  readActor: vi.fn(async () => actor),
  withExistingActor: vi.fn(async () => null),
  async withMutationActor<Result>(
    request: Request,
    mutation: WorkshopProfileMutation<WorkshopDatabaseTransaction, Result>,
    currentEnvironment?: Readonly<Record<string, string | undefined>>,
  ) {
    withMutationActor(request, mutation, currentEnvironment);
    const decision = await mutation(actor, transaction);
    if (decision.status === 'rollback') throw decision.error;
    events.push('commit');
    return { actor, created: false, lookupKeyRotated: false, result: decision.value };
  },
};
const deferCleanupOutbox = vi.fn((outboxId: string) => {
  events.push(`defer:${outboxId}`);
});
const packageDeletionParticipant = vi.fn(async () => []);

function handlersFor(
  handlerEnvironment: Readonly<Record<string, string | undefined>> = environment,
) {
  return createWorkshopAuthoringHttpHandlers({
    requestIdentity,
    environment: handlerEnvironment,
    deferCleanupOutbox,
    packageDeletionParticipant,
  });
}

beforeEach(() => {
  events.length = 0;
  withMutationActor.mockClear();
  deferCleanupOutbox.mockClear();
  operations.createWorkshopNextVersionDraft.mockReset();
  operations.deleteWorkshopUnpublishedPackage.mockReset();
});

afterEach(() => installWorkshopFailureReporter(() => undefined));

describe('Workshop authoring HTTP handlers', () => {
  it('correlates a package operation outage with a safe persistence phase', async () => {
    const reports: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      if (report) reports.push(report);
      return report;
    });
    operations.deleteWorkshopUnpublishedPackage.mockRejectedValue(
      new Error('private runtime configuration'),
    );

    const response = await handlersFor().deleteUnpublishedPackage(requestWith(
      'DELETE', `/workshop/api/authoring/packages/${packageRecordId}`,
      { schemaVersion: 1, data: {} },
    ), parameters({ packageRecordId }));

    expect(response.status).toBe(503);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      operation: 'delete_unpublished_package',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      error: { phase: 'draft_persistence', classification: 'unknown' },
    });
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
    expect(JSON.stringify(reports)).not.toContain('private runtime configuration');
    await expect(response.text()).resolves.not.toContain('private runtime configuration');
    expect(deferCleanupOutbox).not.toHaveBeenCalled();
  });

  it('checks the exact zone flag before body, session, or database work', async () => {
    const request = requestWith(
      'POST',
      `/workshop/api/authoring/packages/${packageRecordId}/next-version`,
      { schemaVersion: 1, data: { clientRequestId } },
    );

    const response = await handlersFor({
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE',
      PUBLIC_SITE_ORIGIN: origin,
    }).createNextVersion(request, parameters({ packageRecordId }));

    expect(response.status).toBe(404);
    expect(request.bodyUsed).toBe(false);
    expect(withMutationActor).not.toHaveBeenCalled();
  });

  it('assembles the next-version command from its package path locator', async () => {
    operations.createWorkshopNextVersionDraft.mockResolvedValue({
      packageRecordId,
      packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      workItemId: '01890d57-02d8-7cc1-98a1-123456789ac0',
      draftId,
      revision: 0,
      baseReleaseId: '01890d57-02d8-7cc1-98a1-123456789ac4',
      baseVersion: '1.0.0',
    });
    const request = requestWith(
      'POST',
      `/workshop/api/authoring/packages/${packageRecordId}/next-version`,
      { schemaVersion: 1, data: { clientRequestId } },
    );

    const response = await handlersFor().createNextVersion(request, parameters({ packageRecordId }));

    expect(response.status).toBe(201);
    expect(withMutationActor).toHaveBeenCalledWith(
      request,
      expect.any(Function),
      environment,
    );
    expect(operations.createWorkshopNextVersionDraft).toHaveBeenCalledWith(
      actor,
      transaction,
      { schemaVersion: 1, data: { clientRequestId, packageRecordId } },
    );
  });

  it('defers the exact cleanup Outbox after commit without exposing it in the response', async () => {
    const outboxId = '01890d57-02d8-7cc1-98a1-123456789ad0';
    const deleted = {
      packageRecordId,
      releasedSlug: true as const,
      reclaimedDraftBytes: 512,
      cleanupBatchIds: ['01890d57-02d8-7cc1-98a1-123456789ad1'],
    };
    operations.deleteWorkshopUnpublishedPackage.mockResolvedValue({
      response: deleted,
      cleanupOutboxIds: [outboxId],
    });

    const response = await handlersFor().deleteUnpublishedPackage(requestWith(
      'DELETE', `/workshop/api/authoring/packages/${packageRecordId}`,
      { schemaVersion: 1, data: {} },
    ), parameters({ packageRecordId }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: deleted });
    expect(events).toEqual(['commit', `defer:${outboxId}`]);
    expect(deferCleanupOutbox).toHaveBeenCalledWith(outboxId, environment);
    // Script Review joins the deletion transaction to hand off its report objects.
    expect(operations.deleteWorkshopUnpublishedPackage).toHaveBeenCalledWith(
      actor,
      transaction,
      expect.anything(),
      { participant: packageDeletionParticipant },
    );
  });

  it('rejects unknown package path parameters before opening the mutation', async () => {
    const response = await handlersFor().deleteUnpublishedPackage(
      requestWith(
        'DELETE',
        `/workshop/api/authoring/packages/${packageRecordId}`,
        { schemaVersion: 1, data: {} },
      ),
      parameters({ packageRecordId, unexpected: 'value' }),
    );

    expect(response.status).toBe(404);
    expect(withMutationActor).not.toHaveBeenCalled();
  });
});
