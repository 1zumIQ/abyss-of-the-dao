import { describe, expect, it, jest } from '@jest/globals';

import { WorkshopIdentityError, type WorkshopActor } from '@/modules/identity/domain';
import type {
  WorkshopExistingProfileCallback,
  WorkshopProfileMutation,
  WorkshopRequestIdentity,
} from '@/modules/identity/server';

import {
  createWorkshopPublicationRequestService,
  type CreateWorkshopPublicationRequestServiceOptions,
  type WorkshopLegacyPublicationRetryConfigurationPort,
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
  });
}

function createAdministrationMutation(
  registerManualRetry: WorkshopPublicationAdministrationMutationPort<TestTransaction>[
    'registerManualRetry'
  ] = async () => ({ changed: true, preparation: { status: 'ready' } }),
): WorkshopPublicationAdministrationMutationPort<TestTransaction> {
  return Object.freeze({ registerManualRetry });
}

function createLegacyConfiguration(
  configureForRetry: WorkshopLegacyPublicationRetryConfigurationPort<TestTransaction>[
    'configureForRetry'
  ] = async () => ({ status: 'not_legacy' }),
): WorkshopLegacyPublicationRetryConfigurationPort<TestTransaction> {
  return Object.freeze({ configureForRetry });
}

function createService(
  actorResult: WorkshopActor | null,
  administration = createAdministration(),
  administrationMutation = createAdministrationMutation(),
  dispatcher = jest.fn<
    CreateWorkshopPublicationRequestServiceOptions<TestTransaction>[
      'dispatcher'
    ]['dispatchRegisteredAttempt']
  >(async () => undefined),
  legacyConfiguration = createLegacyConfiguration(),
) {
  const identity: WorkshopRequestIdentity<TestTransaction> = {
    readActor: jest.fn(async () => actorResult),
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
      legacyConfiguration,
      dispatcher: { dispatchRegisteredAttempt: dispatcher },
    } satisfies CreateWorkshopPublicationRequestServiceOptions<TestTransaction>),
  };
}

describe('Workshop publication request service', () => {
  it('requires a current shared Discord actor before reading publication state', async () => {
    const readPublicationStatus = jest.fn(async () => status());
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
    const readPublicationStatus = jest.fn(async () => status());
    const registerManualRetry = jest.fn<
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

  it('projects a legacy pending publication as recoverable by reviewer retry', async () => {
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
    )).resolves.toMatchObject({ status: 'pending', canRetry: true });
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
    const registerManualRetry = jest.fn<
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
    const readPublicationStatus = jest.fn(async () => status());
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

  it('configures and dispatches a legacy publication in the retry transaction', async () => {
    const registerManualRetry = jest.fn<
      WorkshopPublicationAdministrationMutationPort<TestTransaction>['registerManualRetry']
    >();
    const configureForRetry = jest.fn<
      WorkshopLegacyPublicationRetryConfigurationPort<TestTransaction>['configureForRetry']
    >(async () => ({
      status: 'handled',
      changed: true,
      preparation: { status: 'ready' },
    }));
    const { service, dispatcher } = createService(
      actor(['moderator']),
      createAdministration(),
      createAdministrationMutation(registerManualRetry),
      undefined,
      createLegacyConfiguration(configureForRetry),
    );

    await expect(service.retryPublication(request, {
      releasePublicationId: ids.publication,
      clientRequestId: ids.clientRequest,
    }, {})).resolves.toMatchObject({ changed: true });
    expect(configureForRetry).toHaveBeenCalledWith({
      actor: actor(['moderator']),
      transaction,
      releasePublicationId: ids.publication,
      clientRequestId: ids.clientRequest,
    });
    expect(registerManualRetry).not.toHaveBeenCalled();
    expect(dispatcher).toHaveBeenCalledWith(ids.publication);
  });

  it('re-dispatches an idempotent legacy configuration replay', async () => {
    const configureForRetry = jest.fn<
      WorkshopLegacyPublicationRetryConfigurationPort<TestTransaction>['configureForRetry']
    >(async () => ({
      status: 'handled',
      changed: false,
      preparation: { status: 'ready' },
    }));
    const { service, dispatcher } = createService(
      actor(['moderator']),
      createAdministration(),
      createAdministrationMutation(),
      undefined,
      createLegacyConfiguration(configureForRetry),
    );

    await expect(service.retryPublication(request, {
      releasePublicationId: ids.publication,
      clientRequestId: ids.clientRequest,
    }, {})).resolves.toMatchObject({ changed: false });
    expect(dispatcher).toHaveBeenCalledTimes(1);
  });

  it('re-dispatches an idempotent replay so a post-commit crash can recover', async () => {
    const administrationMutation = createAdministrationMutation(async () => ({
        changed: false,
        preparation: { status: 'ready' },
      }));
    const { service, dispatcher } = createService(
      actor(['moderator']),
      createAdministration(),
      administrationMutation,
    );

    await expect(service.retryPublication(request, {
      releasePublicationId: ids.publication,
      clientRequestId: ids.clientRequest,
    }, {})).resolves.toMatchObject({ changed: false });
    expect(dispatcher).toHaveBeenCalledTimes(1);
  });
});
