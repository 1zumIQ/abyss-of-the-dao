import { describe, expect, it, vi } from 'vitest';

import { WorkshopIdentityError, type WorkshopActor } from '@/modules/identity/domain';
import type {
  WorkshopExistingProfileCallback,
  WorkshopProfileMutation,
  WorkshopRequestIdentity,
} from '@/modules/identity/server';

import {
  createWorkshopPublicationRequestService,
  type CreateWorkshopPublicationRequestServiceOptions,
  type WorkshopPublicationAdministrationPort,
  type WorkshopPublicationAdministrationMutationPort,
} from './request-service';

type TestTransaction = Readonly<{ scope: 'identity-mutation' }>;
const transaction: TestTransaction = Object.freeze({ scope: 'identity-mutation' });

const ids = Object.freeze({
  publication: '01890d57-02d8-7cc1-98a1-123456789a01',
  attempt: '01890d57-02d8-7cc1-98a1-123456789a02',
  profile: '01890d57-02d8-7cc1-98a1-123456789a03',
  clientRequest: '01890d57-02d8-7cc1-98a1-123456789a04',
});

const request = new Request(
  `https://daoyuan.example/workshop/api/review/publications/${ids.publication}`,
);

function actor(roles: WorkshopActor['roles']): WorkshopActor {
  return {
    profileId: ids.profile,
    publisherId: 'pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    status: 'active',
    roles,
  };
}

function status(packageId = 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.example') {
  return {
    releasePublicationId: ids.publication,
    packageId,
    version: '1.0.0',
    status: 'pending',
    executable: true,
    retryAvailableAt: null,
    activeAttemptId: ids.attempt,
    releaseId: null,
    attemptCount: 1,
    attempts: [{
      attemptId: ids.attempt,
      releasePublicationId: ids.publication,
      reason: 'initial',
      initiatedByProfileId: ids.profile,
      status: 'pending',
      generation: null,
      workflowRunId: 'private-workflow-run-id',
      lease: null,
      createdAt: '2026-07-19T01:00:00.000Z',
      startedAt: null,
      finishedAt: null,
      failure: null,
    }],
    objects: { planned: 1, written: 0, verified: 0 },
    createdAt: '2026-07-19T01:00:00.000Z',
    updatedAt: '2026-07-19T01:00:00.000Z',
  } as const;
}

function createAdministration(
  overrides: Partial<WorkshopPublicationAdministrationPort> = {},
): WorkshopPublicationAdministrationPort {
  return Object.freeze({
    readPublicationStatus: overrides.readPublicationStatus
      ?? (async () => status()),
    listPublicationOperations: overrides.listPublicationOperations
      ?? (async () => ({ items: [], nextCursor: null })),
  });
}

function createAdministrationMutation(
  registerManualRetry: WorkshopPublicationAdministrationMutationPort<TestTransaction>[
    'registerManualRetry'
  ] = async () => ({ changed: true, preparation: { status: 'ready' } }),
): WorkshopPublicationAdministrationMutationPort<TestTransaction> {
  return Object.freeze({ registerManualRetry });
}

function createService(
  actorResult: WorkshopActor | null,
  administration = createAdministration(),
  administrationMutation = createAdministrationMutation(),
  dispatcher = vi.fn<
    CreateWorkshopPublicationRequestServiceOptions<TestTransaction>[
      'dispatcher'
    ]['dispatchRegisteredAttempt']
  >(async () => ({ claimed: true, acknowledged: true })),
) {
  const identity: WorkshopRequestIdentity<TestTransaction> = {
    readActor: vi.fn(async () => actorResult),
    async withExistingActor<Result>(
      _request: Request,
      callback: WorkshopExistingProfileCallback<TestTransaction, Result>,
    ) {
      if (!actorResult) return null;
      return {
        actor: actorResult,
        created: false as const,
        lookupKeyRotated: false,
        result: await callback(actorResult, transaction),
      };
    },
    async withMutationActor<Result>(
      _request: Request,
      mutation: WorkshopProfileMutation<TestTransaction, Result>,
    ) {
      if (!actorResult) throw new WorkshopIdentityError(
        'AUTHENTICATION_REQUIRED',
        'Authentication required',
      );
      const decision = await mutation(actorResult, transaction);
      if (decision.status === 'rollback') throw decision.error;
      return {
        actor: actorResult,
        created: false as const,
        lookupKeyRotated: false,
        result: decision.value,
      };
    },
  };
  return {
    identity,
    administration,
    dispatcher,
    service: createWorkshopPublicationRequestService({
      identity,
      administration,
      administrationMutation,
      dispatcher: { dispatchRegisteredAttempt: dispatcher },
    } satisfies CreateWorkshopPublicationRequestServiceOptions<TestTransaction>),
  };
}

describe('Workshop publication request service', () => {
  it('requires a current shared Discord actor before reading publication state', async () => {
    const readPublicationStatus = vi.fn(async () => status());
    const { service } = createService(null, createAdministration({
      readPublicationStatus,
    }));

    await expect(service.getPublicationStatus(
      request,
      { releasePublicationId: ids.publication },
      {},
    )).rejects.toBeInstanceOf(WorkshopIdentityError);
    expect(readPublicationStatus).not.toHaveBeenCalled();
  });

  it('rejects ordinary publishers before resolving reviewer-only state', async () => {
    const readPublicationStatus = vi.fn(async () => status());
    const registerManualRetry = vi.fn<
      WorkshopPublicationAdministrationMutationPort<TestTransaction>['registerManualRetry']
    >(async () => ({ changed: true, preparation: { status: 'ready' } }));
    const { service } = createService(
      actor([]),
      createAdministration({ readPublicationStatus }),
      createAdministrationMutation(registerManualRetry),
    );

    await expect(service.getPublicationStatus(
      request,
      { releasePublicationId: ids.publication },
      {},
    )).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(service.retryPublication(request, {
      releasePublicationId: ids.publication,
      clientRequestId: ids.clientRequest,
    }, {})).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(readPublicationStatus).not.toHaveBeenCalled();
    expect(registerManualRetry).not.toHaveBeenCalled();
  });

  it('limits publication operations to the reviewer package capabilities', async () => {
    const listPublicationOperations = vi.fn(async () => ({
      items: [],
      nextCursor: null,
    }));
    const administration = createAdministration({ listPublicationOperations });

    await createService(actor(['moderator']), administration).service
      .listPublicationOperations(request, {
        packageType: 'all',
        cursor: null,
        limit: 20,
      });
    await createService(actor(['admin']), administration).service
      .listPublicationOperations(request, {
        packageType: 'all',
        cursor: null,
        limit: 20,
      });

    expect(listPublicationOperations).toHaveBeenNthCalledWith(1, {
      allowedPackageTypes: ['mod'],
      query: { packageType: 'all', cursor: null, limit: 20 },
    });
    expect(listPublicationOperations).toHaveBeenNthCalledWith(2, {
      allowedPackageTypes: ['dlc', 'mod'],
      query: { packageType: 'all', cursor: null, limit: 20 },
    });
  });

  it('authorizes MOD reviewers and projects no execution or Blob internals', async () => {
    const { service } = createService(actor(['moderator']));

    const result = await service.getPublicationStatus(
      request,
      { releasePublicationId: ids.publication },
      {},
    );
    expect(result).toMatchObject({
      releasePublicationId: ids.publication,
      packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.example',
      canRetry: true,
    });
    expect(result).not.toHaveProperty('activeAttemptId');
    expect(result).not.toHaveProperty('objects');
    expect(result.attempts[0]).not.toHaveProperty('workflowRunId');
    expect(result.attempts[0]).not.toHaveProperty('lease');
  });

  it('projects an expired running lease as retryable without exposing the lease', async () => {
    const administration = createAdministration({
      readPublicationStatus: async () => ({
        ...status(),
        status: 'running',
        executable: true,
      }),
    });
    const { service } = createService(actor(['moderator']), administration);

    await expect(service.getPublicationStatus(
      request,
      { releasePublicationId: ids.publication },
      {},
    )).resolves.toMatchObject({ status: 'running', canRetry: true });
  });

  it('projects the Registry retry horizon without exposing its claim', async () => {
    const retryAvailableAt = '2026-07-19T01:10:00.000Z';
    const administration = createAdministration({
      readPublicationStatus: async () => ({
        ...status(),
        status: 'running',
        executable: false,
        retryAvailableAt,
      }),
    });
    const { service } = createService(actor(['moderator']), administration);

    await expect(service.getPublicationStatus(
      request,
      { releasePublicationId: ids.publication },
      {},
    )).resolves.toMatchObject({
      status: 'running',
      canRetry: false,
      retryAvailableAt,
    });
  });

  it('keeps a non-retryable start failure visible in list and detail', async () => {
    const failure = {
      code: 'PUBLICATION_WORKFLOW_START_FAILED',
      classification: 'workflow_start' as const,
      retryable: false,
      safeMessage: 'Publication workflow could not start',
    };
    const pending = status();
    const failed = {
      ...pending,
      status: 'failed' as const,
      executable: false,
      activeAttemptId: null,
      attempts: [{
        ...pending.attempts[0],
        status: 'failed' as const,
        workflowRunId: null,
        finishedAt: '2026-07-19T01:00:01.000Z',
        failure: { schemaVersion: 1 as const, data: failure },
      }],
      updatedAt: '2026-07-19T01:00:01.000Z',
    };
    const administration = createAdministration({
      readPublicationStatus: async () => failed,
      listPublicationOperations: async () => ({
        items: [{
          releasePublicationId: ids.publication,
          latestAttemptId: ids.attempt,
          packageId: failed.packageId,
          packageType: 'mod' as const,
          version: failed.version,
          status: 'failed' as const,
          canRetry: false,
          retryAvailableAt: null,
          failure,
          createdAt: failed.createdAt,
          updatedAt: failed.updatedAt,
        }],
        nextCursor: null,
      }),
    });
    const { service } = createService(actor(['moderator']), administration);

    const [operations, detail] = await Promise.all([
      service.listPublicationOperations(request, {
        packageType: 'all',
        cursor: null,
        limit: 20,
      }),
      service.getPublicationStatus(
        request,
        { releasePublicationId: ids.publication },
        {},
      ),
    ]);

    expect(operations.items[0]).toMatchObject({
      status: 'failed',
      canRetry: false,
      retryAvailableAt: null,
      failure,
    });
    expect(detail).toMatchObject({
      status: 'failed',
      canRetry: false,
      retryAvailableAt: null,
      attempts: [{ failure }],
    });
  });

  it('fails closed for an impossible non-executable pending publication', async () => {
    const administration = createAdministration({
      readPublicationStatus: async () => ({
        ...status(),
        executable: false,
        activeAttemptId: null,
        attemptCount: 0,
        attempts: [],
      }),
    });
    const { service } = createService(actor(['moderator']), administration);

    await expect(service.getPublicationStatus(
      request,
      { releasePublicationId: ids.publication },
      {},
    )).rejects.toThrow();
  });

  it('keeps DLC publication access admin-only', async () => {
    const administration = createAdministration({
      readPublicationStatus: async () => status(
        'dlc:daoyuan.example',
      ),
    });
    const moderator = createService(actor(['moderator']), administration).service;
    const admin = createService(actor(['admin']), administration).service;

    await expect(moderator.getPublicationStatus(
      request,
      { releasePublicationId: ids.publication },
      {},
    )).rejects.toMatchObject({ code: 'PUBLICATION_NOT_FOUND' });
    await expect(moderator.retryPublication(request, {
      releasePublicationId: ids.publication,
      clientRequestId: ids.clientRequest,
    }, {})).rejects.toMatchObject({ code: 'PUBLICATION_NOT_FOUND' });
    await expect(admin.getPublicationStatus(
      request,
      { releasePublicationId: ids.publication },
      {},
    )).resolves.toMatchObject({
      packageId: 'dlc:daoyuan.example',
    });
  });

  it('registers the actor and idempotency key before post-commit dispatch', async () => {
    const registerManualRetry = vi.fn<
      WorkshopPublicationAdministrationMutationPort<TestTransaction>['registerManualRetry']
    >(async () => ({
      changed: true,
      preparation: {
        status: 'ready',
        input: {
          releasePublicationId: ids.publication,
          attemptId: ids.attempt,
        },
      },
    }));
    const readPublicationStatus = vi.fn(async () => status());
    const administration = createAdministration({ readPublicationStatus });
    const { service, dispatcher, identity } = createService(
      actor(['moderator']),
      administration,
      createAdministrationMutation(registerManualRetry),
    );

    await expect(service.retryPublication(request, {
      releasePublicationId: ids.publication,
      clientRequestId: ids.clientRequest,
    }, {})).resolves.toMatchObject({ changed: true });
    expect(registerManualRetry).toHaveBeenCalledWith({
      releasePublicationId: ids.publication,
      clientRequestId: ids.clientRequest,
      actor: actor(['moderator']),
      transaction,
    });
    expect(dispatcher).toHaveBeenCalledWith(ids.publication);
    expect(readPublicationStatus).toHaveBeenCalledTimes(1);
    expect(identity.readActor).not.toHaveBeenCalled();
  });

  it('does not turn an idempotent retry replay into implicit recovery', async () => {
    const administrationMutation = createAdministrationMutation(async () => ({
        changed: false,
        preparation: { status: 'ready' },
      }));
    const dispatcher = vi.fn(async () => {
      throw new Error('provider unavailable after commit');
    });
    const { service } = createService(
      actor(['moderator']),
      createAdministration(),
      administrationMutation,
      dispatcher,
    );

    await expect(service.retryPublication(request, {
      releasePublicationId: ids.publication,
      clientRequestId: ids.clientRequest,
    }, {})).resolves.toMatchObject({ changed: false });
    expect(dispatcher).not.toHaveBeenCalled();
  });

  it('does not report retry success when dispatch persistence is unconfirmed', async () => {
    const dispatcher = vi.fn(async () => {
      throw new Error('dispatch persistence unavailable');
    });
    const readPublicationStatus = vi.fn(async () => status());
    const { service } = createService(
      actor(['moderator']),
      createAdministration({ readPublicationStatus }),
      createAdministrationMutation(),
      dispatcher,
    );

    await expect(service.retryPublication(request, {
      releasePublicationId: ids.publication,
      clientRequestId: ids.clientRequest,
    }, {})).rejects.toThrow('dispatch persistence unavailable');
    expect(readPublicationStatus).not.toHaveBeenCalled();
  });
});
