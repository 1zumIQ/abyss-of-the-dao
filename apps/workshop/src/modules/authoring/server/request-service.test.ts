import { describe, expect, it, jest } from '@jest/globals';

import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server';

import { createWorkshopAuthoringRequestService } from './request-service';
import type { WorkshopAuthoringService } from './service';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = Object.freeze({ kind: 'transaction' });
const request = new Request('https://daoyuan.example/workshop/api/authoring');
const environment = Object.freeze({ VERCEL_ENV: 'preview' });

function serviceWith(
  overrides: Partial<WorkshopAuthoringService<typeof transaction>> = {},
): WorkshopAuthoringService<typeof transaction> {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected authoring operation');
  };
  return {
    createMod: unused,
    createDlc: unused,
    getDraft: unused,
    listPackages: unused,
    saveDraft: unused,
    createEntry: unused,
    updateEntry: unused,
    convertEntry: unused,
    deleteEntry: unused,
    reorderEntries: unused,
    createPortraitVariant: unused,
    deletePortraitVariant: unused,
    deleteUnpublishedPackage: unused,
    ...overrides,
  };
}

function requestIdentityWith(
  existing = true,
): WorkshopRequestIdentity<typeof transaction> {
  return {
    readActor: jest.fn(async () => actor),
    async withExistingActor(_request, callback) {
      if (!existing) return null;
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: await callback(actor, transaction),
      };
    },
    async withMutationActor(_request, mutation) {
      const decision = await mutation(actor, transaction);
      if (decision.status === 'rollback') throw decision.error;
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: decision.value,
      };
    },
  };
}

describe('Workshop authoring request service', () => {
  it('runs mutations with the session-derived actor and identity transaction', async () => {
    const createMod = jest.fn<WorkshopAuthoringService<typeof transaction>['createMod']>(
      async () => ({
        packageRecordId: '01890d57-02d8-7cc1-98a1-123456789abd',
        packageId: `mod:${actor.publisherId}.snow`,
        workItemId: '01890d57-02d8-7cc1-98a1-123456789abe',
        draftId: '01890d57-02d8-7cc1-98a1-123456789abf',
        revision: 0,
      }),
    );
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(),
      serviceWith({ createMod }),
    );
    const command = { schemaVersion: 1, data: { displayName: 'Snow', slug: 'snow' } };

    await expect(authoring.createMod(request, command, environment)).resolves.toMatchObject({
      revision: 0,
    });
    expect(createMod).toHaveBeenCalledWith(actor, transaction, command);
  });

  it('keeps authorized reads in the existing-profile transaction', async () => {
    const listPackages = jest.fn<
      WorkshopAuthoringService<typeof transaction>['listPackages']
    >(async () => []);
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(),
      serviceWith({ listPackages }),
    );
    const command = { schemaVersion: 1, data: {} };

    await expect(authoring.listPackages(request, command, environment)).resolves.toEqual([]);
    expect(listPackages).toHaveBeenCalledWith(actor, transaction, command);
  });

  it('keeps narrow entry mutations inside the identity transaction', async () => {
    const createEntry = jest.fn<
      WorkshopAuthoringService<typeof transaction>['createEntry']
    >(async () => ({
      draftId: '01890d57-02d8-7cc1-98a1-123456789abd',
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abe',
      revision: 1,
      changed: true,
      payloadBytes: 512,
    }));
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(),
      serviceWith({ createEntry }),
    );
    const command = {
      schemaVersion: 1,
      data: {
        draftId: '01890d57-02d8-7cc1-98a1-123456789abd',
        expectedRevision: 0,
        type: 'worldbook',
        label: 'Lore',
      },
    };

    await expect(authoring.createEntry(request, command, environment)).resolves.toMatchObject({
      revision: 1,
    });
    expect(createEntry).toHaveBeenCalledWith(actor, transaction, command);
  });

  it('returns an empty private worklist without creating a missing profile', async () => {
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(false),
      serviceWith(),
    );
    await expect(authoring.listPackages(request, {
      schemaVersion: 1,
      data: {},
    })).resolves.toEqual([]);
  });

  it('maps only known package slug constraints after transaction rollback', async () => {
    const createMod = jest.fn<WorkshopAuthoringService<typeof transaction>['createMod']>(
      async () => {
        throw Object.assign(new Error('unique conflict'), {
          code: '23505',
          constraint: 'workshop_packages_mod_owner_slug_unique',
        });
      },
    );
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(),
      serviceWith({ createMod }),
    );

    await expect(authoring.createMod(request, {
      schemaVersion: 1,
      data: { displayName: 'Snow', slug: 'snow' },
    })).rejects.toMatchObject({
      name: 'WorkshopAuthoringError',
      code: 'PACKAGE_SLUG_CONFLICT',
    });
  });
});
