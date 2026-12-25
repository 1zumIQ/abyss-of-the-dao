import {
  WorkshopIdentityError,
  WorkshopPublisherAdministrationError,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopPublisherAdministrationService,
} from '@daoyuan/workshop-governance/identity/server/publisher-administration/service';
import { describe, expect, it, vi } from 'vitest';

import {
  collectFailureReports,
  enabledWorkshopEnvironment as enabledEnvironment,
  expectPrivateNoStore,
  fromForeignOrigin,
  jsonMutationRequest,
  unobservedParams,
  workshopRequest as request,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

import { createWorkshopPublisherAdminHttpHandlers } from './handlers';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const mutationId = '0198a111-2222-7333-8444-555555555551';
const packageRecordId = '0198a111-2222-7333-8444-555555555552';
const occurredAt = '2026-07-19T04:00:00.000Z';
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

type Handlers = ReturnType<typeof createWorkshopPublisherAdminHttpHandlers>;

function handlersFor(
  administration: Service,
  options: Readonly<{
    readActor?: () => Promise<WorkshopActor | null>;
    /** Opens a second transaction, which only a mutation needs. */
    runInTransaction?: <Result>(operation: (value: object) => Promise<Result>) => Promise<Result>;
    environment?: Readonly<Record<string, string>>;
    requirePrimarySession?: () => Promise<undefined>;
  }> = {},
): Handlers {
  const readActor = options.readActor ?? (async () => adminActor);
  return createWorkshopPublisherAdminHttpHandlers({
    requestIdentity: {
      readActor,
      withExistingActor: async (_request, callback) => {
        const actor = await readActor();
        return actor && { actor, result: await callback(actor, transaction) };
      },
    },
    runInTransaction: options.runInTransaction ?? ((operation) => operation(transaction)),
    administration,
    requirePrimarySession: options.requirePrimarySession ?? allowPrimarySession,
    environment: options.environment ?? enabledEnvironment,
  });
}

function mutationRequest(
  pathname: string,
  method: 'PUT' | 'DELETE',
  data: unknown,
): Request {
  return jsonMutationRequest(pathname, { schemaVersion: 1, data }, { method });
}

const statusPath = `/workshop/api/admin/publishers/${publisherId}/status`;
const rolePath = `/workshop/api/admin/roles/${publisherId}/moderator`;
const statusCommand = Object.freeze({
  mutationId,
  publisherId,
  expectedSecurityRevision: 0,
  expectedStatus: 'active',
  status: 'banned',
  reason: 'Policy violation',
});
const grantCommand = Object.freeze({
  mutationId,
  publisherId,
  expectedSecurityRevision: 0,
  action: 'grant',
  role: 'moderator',
  expectedAssigned: false,
  reason: 'Add review coverage',
});
const roleParams = () => Promise.resolve({ publisherId, role: 'moderator' });
const publisherParams = () => Promise.resolve({ publisherId });

type HandlerCase = readonly [
  name: string,
  request: () => Request,
  call: (handlers: Handlers, request: Request, params: Promise<Readonly<Record<string, string>>>) => Promise<Response>,
];

const readHandlerCases: readonly HandlerCase[] = [
  ['listPublishers', () => request('/workshop/api/admin/publishers'), (handlers, value) => handlers.listPublishers(value)],
  ['getPublisher', () => request(`/workshop/api/admin/publishers/${publisherId}`), (handlers, value, params) => handlers.getPublisher(value, params)],
  ['listPunishments', () => request(`/workshop/api/admin/publishers/${publisherId}/punishments`), (handlers, value, params) => handlers.listPunishments(value, params)],
  ['listWorks', () => request(`/workshop/api/admin/publishers/${publisherId}/works`), (handlers, value, params) => handlers.listWorks(value, params)],
  ['listRoleHistory', () => request(`/workshop/api/admin/roles/${publisherId}`), (handlers, value, params) => handlers.listRoleHistory(value, params)],
];

const mutationHandlerCases: readonly HandlerCase[] = [
  ['setStatus', () => mutationRequest(statusPath, 'PUT', statusCommand), (handlers, value, params) => handlers.setStatus(value, params)],
  ['grantRole', () => mutationRequest(rolePath, 'PUT', grantCommand), (handlers, value, params) => handlers.grantRole(value, params)],
  [
    'revokeRole',
    () => mutationRequest(rolePath, 'DELETE', { ...grantCommand, action: 'revoke', expectedAssigned: true }),
    (handlers, value, params) => handlers.revokeRole(value, params),
  ],
];

describe.each([...readHandlerCases, ...mutationHandlerCases])(
  'Workshop publisher administration %s zone gate',
  (_name, buildRequest, call) => {
    it('applies the zone gate before session, identity, or input reads', async () => {
      const service = createService();
      const readActor = vi.fn(async () => adminActor);
      const requirePrimarySession = vi.fn(async () => undefined);
      const params = unobservedParams();
      const value = buildRequest();

      const response = await call(
        handlersFor(service, { readActor, requirePrimarySession, environment: {} }),
        value,
        params,
      );

      expect(response.status).toBe(404);
      expect(value.bodyUsed).toBe(false);
      expect(params.then).not.toHaveBeenCalled();
      expect(requirePrimarySession).not.toHaveBeenCalled();
      expect(readActor).not.toHaveBeenCalled();
    });
  },
);

describe.each(mutationHandlerCases)(
  'Workshop publisher administration %s origin boundary',
  (_name, buildRequest, call) => {
    it('fails mutation origin checks closed before consuming or dispatching the body', async () => {
      const service = createService();
      const params = unobservedParams();
      const value = fromForeignOrigin(buildRequest());

      const response = await call(handlersFor(service), value, params);

      expect(response.status).toBe(404);
      expect(value.bodyUsed).toBe(false);
      expect(params.then).not.toHaveBeenCalled();
      expect(service.setStatus).not.toHaveBeenCalled();
      expect(service.grantRole).not.toHaveBeenCalled();
      expect(service.revokeRole).not.toHaveBeenCalled();
    });

    it('reports a site origin no mutation can pass and answers unavailable', async () => {
      const reports = collectFailureReports();
      const service = createService();
      const { PUBLIC_SITE_ORIGIN: _origin, ...environment } = enabledEnvironment;

      const response = await call(handlersFor(service, { environment }), buildRequest(), unobservedParams());

      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toMatchObject({ data: { code: 'SERVICE_UNAVAILABLE' } });
      expect(reports).toMatchObject([{ subsystem: 'administration', httpStatus: 503, error: { classification: 'configuration' } }]);
    });
  },
);

describe.each(readHandlerCases)('Workshop publisher administration %s read', (_name, buildRequest, call) => {
  it('reads on the snapshot that read its actor, without a second transaction', async () => {
    const response = await call(handlersFor(createService(), {
      runInTransaction: async () => { throw new Error('A read opened a second transaction'); },
    }), buildRequest(), publisherParams());

    expect(response.status).toBe(200);
  });

  it('is forbidden for a session without a provisioned profile', async () => {
    const response = await call(
      handlersFor(createService(), { readActor: async () => null }),
      buildRequest(),
      publisherParams(),
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });
});

describe('Workshop publisher administration HTTP handlers', () => {
  it('validates strict role commands and returns private no-store V1 responses', async () => {
    const service = createService();

    const response = await handlersFor(service).grantRole(
      mutationRequest(rolePath, 'PUT', grantCommand),
      roleParams(),
    );

    expect(response.status).toBe(200);
    expectPrivateNoStore(response);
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
  });

  it('strips additive role command fields before granting', async () => {
    const service = createService();

    const compatible = await handlersFor(service).grantRole(
      mutationRequest(rolePath, 'PUT', { ...grantCommand, futureField: true }),
      roleParams(),
    );

    expect(compatible.status).toBe(200);
    expect(service.grantRole).toHaveBeenCalledWith(
      adminActor,
      transaction,
      { schemaVersion: 1, data: grantCommand },
    );
  });

  it.each([
    ['forbidden administration', new WorkshopIdentityError('FORBIDDEN', 'forbidden'), 403, 'FORBIDDEN'],
    [
      'a missing publisher',
      new WorkshopPublisherAdministrationError('PUBLISHER_NOT_FOUND', 'missing'),
      404,
      'NOT_FOUND',
    ],
  ] as const)('distinguishes %s on the detail resource', async (_label, failure, status, code) => {
    const service = createService({
      getPublisher: vi.fn(async () => {
        throw failure;
      }),
    });

    const response = await handlersFor(service).getPublisher(
      request(`/workshop/api/admin/publishers/${publisherId}`),
      publisherParams(),
    );

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({ data: { code } });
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

    const response = await handlersFor(service).listWorks(
      request(
        `/workshop/api/admin/publishers/${publisherId}/works?limit=10&cursorLastPublishedAt=${encodeURIComponent(occurredAt)}&cursorPackageId=${encodeURIComponent(packageId)}`,
      ),
      publisherParams(),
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
  });

  it('rejects a partial works cursor', async () => {
    const service = createService();

    const response = await handlersFor(service).listWorks(
      request(
        `/workshop/api/admin/publishers/${publisherId}/works?cursorPackageId=${encodeURIComponent(`mod:${publisherId}.example`)}`,
      ),
      publisherParams(),
    );

    expect(response.status).toBe(400);
    expect(service.listWorks).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown query key', '?unexpected=1'],
    ['an over-long search', `?q=${'a'.repeat(129)}`],
  ])('rejects a publisher list with %s', async (_label, query) => {
    const service = createService();

    const response = await handlersFor(service).listPublishers(
      request(`/workshop/api/admin/publishers${query}`),
    );

    expect(response.status).toBe(400);
    expect(service.listPublishers).not.toHaveBeenCalled();
  });

  it('strips accidental private publisher list fields', async () => {
    const leakingService = createService({
      listPublishers: vi.fn(async () => ({
        items: [{ ...summary, discordSubjectKey: `dsk_v1_${'a'.repeat(64)}` }],
        nextCursor: null,
      })),
    });

    const response = await handlersFor(leakingService).listPublishers(
      request('/workshop/api/admin/publishers?limit=10'),
    );

    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).not.toContain('dsk_v1_');
  });

  it('normalizes the publisher search before listing', async () => {
    const service = createService();

    const searched = await handlersFor(service).listPublishers(
      request('/workshop/api/admin/publishers?q=%20Snow%20%20Studio'),
    );

    expect(searched.status).toBe(200);
    expect(service.listPublishers).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ search: 'Snow Studio' }),
    );
  });
});
