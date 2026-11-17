import {
  WorkshopIdentityError,
  WorkshopPublisherAdministrationError,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopPublisherAdministrationService,
} from '@daoyuan/workshop-governance/identity/server/publisher-administration/service';
import { describe, expect, it, vi } from 'vitest';

import { createWorkshopPublisherAdminHttpHandlers } from './handlers';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const mutationId = '0198a111-2222-7333-8444-555555555551';
const packageRecordId = '0198a111-2222-7333-8444-555555555552';
const occurredAt = '2026-07-19T04:00:00.000Z';
const enabledEnvironment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
});
const allowPrimarySession = vi.fn(async () => undefined);
const transaction = Object.freeze({ name: 'transaction' });
const adminActor: WorkshopActor = {
  profileId: '0198a111-2222-7333-8444-555555555553',
  publisherId,
  status: 'active',
  roles: ['admin'],
};

type Service = WorkshopPublisherAdministrationService<object>;

const summary = Object.freeze({
  publisherId,
  securityRevision: 0,
  username: 'publisher',
  displayName: 'Publisher',
  status: 'active' as const,
  roles: ['admin' as const],
  createdAt: occurredAt,
  updatedAt: occurredAt,
  lastSeenAt: occurredAt,
  packageCount: 1,
  publishedPackageCount: 1,
  releaseCount: 2,
});

function createService(
  overrides: Partial<Service> = {},
): Service {
  return {
    listPublishers: vi.fn<
      Service['listPublishers']
    >(async () => ({ items: [summary], nextCursor: null })),
    getPublisher: vi.fn<
      Service['getPublisher']
    >(async () => ({ ...summary, viewerIsTarget: false })),
    listPunishments: vi.fn<
      Service['listPunishments']
    >(async () => ({
      publisherId,
      securityRevision: 0,
      items: [],
      nextCursor: null,
    })),
    listWorks: vi.fn<
      Service['listWorks']
    >(async () => ({
      publisherId,
      items: [],
      nextCursor: null,
    })),
    listRoleHistory: vi.fn<
      Service['listRoleHistory']
    >(async () => ({
      publisherId,
      securityRevision: 0,
      currentRoles: ['admin' as const],
      items: [],
      nextCursor: null,
    })),
    setStatus: vi.fn<
      Service['setStatus']
    >(async () => ({
      mutationId,
      publisherId,
      securityRevision: 1,
      status: 'banned' as const,
      roles: ['admin' as const],
      occurredAt,
    })),
    grantRole: vi.fn<
      Service['grantRole']
    >(async () => ({
      mutationId,
      publisherId,
      securityRevision: 1,
      status: 'active' as const,
      roles: ['moderator' as const],
      occurredAt,
    })),
    revokeRole: vi.fn<
      Service['revokeRole']
    >(async () => ({
      mutationId,
      publisherId,
      securityRevision: 1,
      status: 'active' as const,
      roles: [],
      occurredAt,
    })),
    ...overrides,
  };
}

function administrationDependencies(
  administration: Service,
  readActor = vi.fn(async (): Promise<WorkshopActor | null> => adminActor),
) {
  return {
    requestIdentity: { readActor },
    runInTransaction: <Result>(operation: (value: object) => Promise<Result>) => (
      operation(transaction)
    ),
    administration,
  };
}

function mutationRequest(
  pathname: string,
  method: 'PUT' | 'DELETE',
  data: unknown,
): Request {
  return new Request(`https://daoyuan.example${pathname}`, {
    method,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Origin: 'https://daoyuan.example',
    },
    body: JSON.stringify({ schemaVersion: 1, data }),
  });
}

describe('Workshop publisher administration HTTP handlers', () => {
  it('applies the zone gate before origin checks or identity reads', async () => {
    const service = createService();
    const readActor = vi.fn(async () => adminActor);
    const evaluate = vi.fn(() => ({ ok: true as const }));
    const handlers = createWorkshopPublisherAdminHttpHandlers({
      ...administrationDependencies(service, readActor),
      requirePrimarySession: allowPrimarySession,
      mutationBoundary: { evaluate },
      environment: {},
    });
    const response = await handlers.setStatus(
      mutationRequest(
        `/workshop/api/admin/publishers/${publisherId}/status`,
        'PUT',
        {
          mutationId,
          publisherId,
          expectedSecurityRevision: 0,
          expectedStatus: 'active',
          status: 'banned',
          reason: 'Policy violation',
        },
      ),
      Promise.resolve({ publisherId }),
    );
    expect(response.status).toBe(404);
    expect(evaluate).not.toHaveBeenCalled();
    expect(readActor).not.toHaveBeenCalled();
    expect(service.setStatus).not.toHaveBeenCalled();
  });

  it('fails mutation origin checks closed before consuming or dispatching the body', async () => {
    const service = createService();
    const handlers = createWorkshopPublisherAdminHttpHandlers({
      ...administrationDependencies(service),
      requirePrimarySession: allowPrimarySession,
      mutationBoundary: {
        evaluate: () => ({ ok: false, reason: 'ORIGIN_FORBIDDEN' }),
      },
      environment: enabledEnvironment,
    });
    const request = mutationRequest(
      `/workshop/api/admin/publishers/${publisherId}/status`,
      'PUT',
      {
        mutationId,
        publisherId,
        expectedSecurityRevision: 0,
        expectedStatus: 'active',
        status: 'banned',
        reason: 'Policy violation',
      },
    );
    const response = await handlers.setStatus(
      request,
      Promise.resolve({ publisherId }),
    );
    expect(response.status).toBe(404);
    expect(request.bodyUsed).toBe(false);
    expect(service.setStatus).not.toHaveBeenCalled();
  });

  it('validates strict role commands and returns private no-store V1 responses', async () => {
    const service = createService();
    const handlers = createWorkshopPublisherAdminHttpHandlers({
      ...administrationDependencies(service),
      requirePrimarySession: allowPrimarySession,
      mutationBoundary: { evaluate: () => ({ ok: true }) },
      environment: enabledEnvironment,
    });
    const response = await handlers.grantRole(
      mutationRequest(
        `/workshop/api/admin/roles/${publisherId}/moderator`,
        'PUT',
        {
          mutationId,
          publisherId,
          expectedSecurityRevision: 0,
          action: 'grant',
          role: 'moderator',
          expectedAssigned: false,
          reason: 'Add review coverage',
        },
      ),
      Promise.resolve({ publisherId, role: 'moderator' }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        mutationId,
        publisherId,
        securityRevision: 1,
        status: 'active',
        roles: ['moderator'],
        occurredAt,
      },
    });
    expect(service.grantRole).toHaveBeenCalledTimes(1);

    const compatible = await handlers.grantRole(
      mutationRequest(
        `/workshop/api/admin/roles/${publisherId}/moderator`,
        'PUT',
        {
          mutationId,
          publisherId,
          expectedSecurityRevision: 0,
          action: 'grant',
          role: 'moderator',
          expectedAssigned: false,
          reason: 'Add review coverage',
          futureField: true,
        },
      ),
      Promise.resolve({ publisherId, role: 'moderator' }),
    );
    expect(compatible.status).toBe(200);
    expect(service.grantRole).toHaveBeenLastCalledWith(
      adminActor,
      transaction,
      {
        schemaVersion: 1,
        data: {
          mutationId,
          publisherId,
          expectedSecurityRevision: 0,
          action: 'grant',
          role: 'moderator',
          expectedAssigned: false,
          reason: 'Add review coverage',
        },
      },
    );
  });

  it('distinguishes forbidden administration from missing detail resources', async () => {
    const forbiddenService = createService({
      getPublisher: vi.fn(async () => {
        throw new WorkshopIdentityError('FORBIDDEN', 'forbidden');
      }),
    });
    const missingService = createService({
      getPublisher: vi.fn(async () => {
        throw new WorkshopPublisherAdministrationError(
          'PUBLISHER_NOT_FOUND',
          'missing',
        );
      }),
    });
    const forbiddenHandlers = createWorkshopPublisherAdminHttpHandlers({
      ...administrationDependencies(forbiddenService),
      requirePrimarySession: allowPrimarySession,
      mutationBoundary: { evaluate: () => ({ ok: true }) },
      environment: enabledEnvironment,
    });
    const missingHandlers = createWorkshopPublisherAdminHttpHandlers({
      ...administrationDependencies(missingService),
      requirePrimarySession: allowPrimarySession,
      mutationBoundary: { evaluate: () => ({ ok: true }) },
      environment: enabledEnvironment,
    });
    const request = new Request(
      `https://daoyuan.example/workshop/api/admin/publishers/${publisherId}`,
    );
    const [forbidden, missing] = await Promise.all([
      forbiddenHandlers.getPublisher(request, Promise.resolve({ publisherId })),
      missingHandlers.getPublisher(request, Promise.resolve({ publisherId })),
    ]);
    expect(forbidden.status).toBe(403);
    expect(missing.status).toBe(404);
    await expect(forbidden.json()).resolves.toMatchObject({
      data: { code: 'FORBIDDEN' },
    });
    await expect(missing.json()).resolves.toMatchObject({
      data: { code: 'NOT_FOUND' },
    });
  });

  it('returns 403 when the primary session has no provisioned profile', async () => {
    const service = createService();
    const handlers = createWorkshopPublisherAdminHttpHandlers({
      ...administrationDependencies(service, vi.fn(async () => null)),
      requirePrimarySession: allowPrimarySession,
      mutationBoundary: { evaluate: () => ({ ok: true }) },
      environment: enabledEnvironment,
    });

    const response = await handlers.listPublishers(new Request(
      'https://daoyuan.example/workshop/api/admin/publishers?limit=10',
    ));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      data: { code: 'FORBIDDEN' },
    });
    expect(service.listPublishers).not.toHaveBeenCalled();
  });

  it('exposes a publisher\'s works with their cursor and moderation state', async () => {
    const packageId = `mod:${publisherId}.example`;
    const service = createService({
      listWorks: vi.fn(async () => ({
        publisherId,
        items: [{
          packageRecordId,
          packageId,
          packageType: 'mod' as const,
          title: 'Example',
          latestVersion: '1.0.0',
          releaseCount: 2,
          lastPublishedAt: occurredAt,
          availability: 'available' as const,
          availabilityRevision: 0,
          availabilityUpdatedAt: occurredAt,
        }],
        nextCursor: { lastPublishedAt: occurredAt, packageId },
      })),
    });
    const handlers = createWorkshopPublisherAdminHttpHandlers({
      ...administrationDependencies(service),
      requirePrimarySession: allowPrimarySession,
      mutationBoundary: { evaluate: () => ({ ok: true }) },
      environment: enabledEnvironment,
    });
    const response = await handlers.listWorks(
      new Request(
        `https://daoyuan.example/workshop/api/admin/publishers/${publisherId}/works?limit=10&cursorLastPublishedAt=${encodeURIComponent(occurredAt)}&cursorPackageId=${encodeURIComponent(packageId)}`,
      ),
      Promise.resolve({ publisherId }),
    );
    expect(response.status).toBe(200);
    expect(service.listWorks).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      publisherId,
      { cursor: { lastPublishedAt: occurredAt, packageId }, limit: 10 },
    );
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: {
        publisherId,
        items: [{
          packageRecordId,
          title: 'Example',
          latestVersion: '1.0.0',
          releaseCount: 2,
          availability: 'available',
          availabilityRevision: 0,
        }],
        nextCursor: { lastPublishedAt: occurredAt, packageId },
      },
    });

    const partialCursor = await handlers.listWorks(
      new Request(
        `https://daoyuan.example/workshop/api/admin/publishers/${publisherId}/works?cursorPackageId=${encodeURIComponent(packageId)}`,
      ),
      Promise.resolve({ publisherId }),
    );
    expect(partialCursor.status).toBe(400);
  });

  it('rejects unknown queries and strips accidental private response fields', async () => {
    const leakingService = createService({
      listPublishers: vi.fn(async () => ({
        items: [{ ...summary, discordSubjectKey: `dsk_v1_${'a'.repeat(64)}` }],
        nextCursor: null,
      })),
    });
    const handlers = createWorkshopPublisherAdminHttpHandlers({
      ...administrationDependencies(leakingService),
      requirePrimarySession: allowPrimarySession,
      mutationBoundary: { evaluate: () => ({ ok: true }) },
      environment: enabledEnvironment,
    });
    const invalidQuery = await handlers.listPublishers(new Request(
      'https://daoyuan.example/workshop/api/admin/publishers?unexpected=1',
    ));
    expect(invalidQuery.status).toBe(400);
    expect(leakingService.listPublishers).not.toHaveBeenCalled();

    const response = await handlers.listPublishers(new Request(
      'https://daoyuan.example/workshop/api/admin/publishers?limit=10',
    ));
    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).not.toContain('dsk_v1_');

    const searched = await handlers.listPublishers(new Request(
      'https://daoyuan.example/workshop/api/admin/publishers?q=%20Snow%20%20Studio',
    ));
    expect(searched.status).toBe(200);
    expect(leakingService.listPublishers).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ search: 'Snow Studio' }),
    );
    const tooLong = await handlers.listPublishers(new Request(
      `https://daoyuan.example/workshop/api/admin/publishers?q=${'a'.repeat(129)}`,
    ));
    expect(tooLong.status).toBe(400);
  });
});
