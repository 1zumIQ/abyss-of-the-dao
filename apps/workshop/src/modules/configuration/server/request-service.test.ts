import { describe, expect, it, jest } from '@jest/globals';

import type { WorkshopRequestIdentity } from '@/modules/identity/server';
import {
  DEFAULT_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE,
  MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
  MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
  workshopConfigurationListDataSchemaV1,
  workshopConfigurationListQueryCodec,
} from '@/modules/configuration/domain';

import { createWorkshopConfigurationRequestService } from './request-service';
import type { WorkshopConfigurationService } from './service';

const request = new Request('https://daoyuan.example/workshop/api/configurations');
const createCommand = {
  schemaVersion: 1 as const,
  data: { cardDataName: '《道渊》v5.2' },
};

function missingIdentity(onMutation = jest.fn()): WorkshopRequestIdentity<string> {
  return {
    readActor: async () => null,
    withExistingActor: async () => null,
    async withMutationActor() {
      onMutation();
      throw new Error('Mutation must not run');
    },
  };
}

function service(overrides: Partial<WorkshopConfigurationService<string>> = {}) {
  return {
    list: jest.fn(),
    get: jest.fn(),
    bootstrap: jest.fn(),
    create: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
    planUpgrade: jest.fn(),
    applyUpgrade: jest.fn(),
    ...overrides,
  } as unknown as WorkshopConfigurationService<string>;
}

describe('Workshop configuration request service', () => {
  it('returns an empty list for a verified identity with no profile without lazy creation', async () => {
    const mutation = jest.fn();
    const configurations = service();
    const requestService = createWorkshopConfigurationRequestService(
      missingIdentity(mutation),
      configurations,
      {
        runReadTransaction: async (operation) => operation('read-transaction'),
        hasVerifiedSession: async () => true,
      },
    );

    await expect(requestService.list(request)).resolves.toEqual({
      configurations: [],
      nextCursor: null,
      quota: {
        activeConfigurationCount: 0,
        persistedEnvelopeBytes: 0,
        maxActiveConfigurations: MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
        maxPersistedEnvelopeBytes: MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
        exceeded: false,
      },
    });
    expect(mutation).not.toHaveBeenCalled();
    expect(configurations.list).not.toHaveBeenCalled();
  });

  it('rejects a malformed opaque cursor even when the verified profile is absent', async () => {
    const requestService = createWorkshopConfigurationRequestService(
      missingIdentity(),
      service(),
      {
        runReadTransaction: async (operation) => operation('read-transaction'),
        hasVerifiedSession: async () => true,
      },
    );

    await expect(requestService.list(request, {
      schemaVersion: 1,
      data: { cursor: 'not_canonical_json', limit: 20 },
    })).rejects.toMatchObject({ code: 'CONFIGURATION_LIST_CURSOR_INVALID' });
  });

  it('forwards a versioned page query through the existing-profile read transaction', async () => {
    const query = workshopConfigurationListQueryCodec.encode({
      cursor: null,
      limit: DEFAULT_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE,
    });
    const list = jest.fn<WorkshopConfigurationService<string>['list']>(async () => (
      workshopConfigurationListDataSchemaV1.parse({
      configurations: [],
      nextCursor: null,
      quota: {
        activeConfigurationCount: 0,
        persistedEnvelopeBytes: 0,
        maxActiveConfigurations: MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
        maxPersistedEnvelopeBytes: MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
        exceeded: false,
      },
      })
    ));
    const configurations = service({ list });
    const identity: WorkshopRequestIdentity<string> = {
      readActor: async () => null,
      withMutationActor: async () => { throw new Error('unexpected mutation'); },
      withExistingActor: async (_request, operation) => ({
        actor: { profileId: '01890d57-02d8-7cc1-98a1-123456789ab1' },
        result: await operation({
          profileId: '01890d57-02d8-7cc1-98a1-123456789ab1',
          publisherId: `pub_v1_${'a'.repeat(32)}`,
          status: 'active',
          roles: [],
        }, 'read-transaction'),
      } as never),
    };
    const requestService = createWorkshopConfigurationRequestService(
      identity,
      configurations,
      {
        runReadTransaction: async (operation) => operation('read-transaction'),
        hasVerifiedSession: async () => true,
      },
    );

    await requestService.list(request, query);
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'active' }),
      'read-transaction',
      query,
    );
  });

  it('uses same-shape not found for detail and plan when the verified profile is absent', async () => {
    const requestService = createWorkshopConfigurationRequestService(
      missingIdentity(),
      service(),
      {
        runReadTransaction: async (operation) => operation('read-transaction'),
        hasVerifiedSession: async () => true,
      },
    );

    await expect(requestService.get(
      request,
      '01890d57-02d8-7cc1-98a1-123456789ab2',
    )).rejects.toMatchObject({ code: 'CONFIGURATION_NOT_FOUND' });
    await expect(requestService.planUpgrade(request, {
      schemaVersion: 1,
      data: {
        configurationId: '01890d57-02d8-7cc1-98a1-123456789ab2',
        expectedRevision: 0,
        packageIds: [`mod:pub_v1_${'a'.repeat(32)}.snow`],
      },
    })).rejects.toMatchObject({ code: 'CONFIGURATION_NOT_FOUND' });
  });

  it('distinguishes an unauthenticated request from an unknown verified profile', async () => {
    const requestService = createWorkshopConfigurationRequestService(
      missingIdentity(),
      service(),
      {
        runReadTransaction: async (operation) => operation('read-transaction'),
        hasVerifiedSession: async () => false,
      },
    );
    await expect(requestService.list(request)).rejects.toMatchObject({
      code: 'AUTHENTICATION_REQUIRED',
    });
  });

  it('serves bootstrap in a read transaction without creating a profile', async () => {
    const mutation = jest.fn();
    const bootstrap = Object.freeze({ marker: 'bootstrap' });
    const configurations = service({
      bootstrap: jest.fn(async (transaction) => {
        expect(transaction).toBe('read-transaction');
        return bootstrap as never;
      }),
    });
    const requestService = createWorkshopConfigurationRequestService(
      missingIdentity(mutation),
      configurations,
      {
        runReadTransaction: async (operation) => operation('read-transaction'),
        hasVerifiedSession: async () => true,
      },
    );

    await expect(requestService.bootstrap(request, createCommand)).resolves.toBe(bootstrap);
    expect(mutation).not.toHaveBeenCalled();
  });
});
