import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  WorkshopDraftResolutionPreviewError,
  type readDraftResolutionPreview,
} from '@daoyuan/editor/authoring/server/draft-resolution-preview';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopReadOnlyRequestIdentity } from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import {
  expectPrivateNoStore,
  inexactZoneFlagEnvironment,
} from '@/app/workshop/api/_lib/__tests__/handler-http';
import { workshopValidationCatalog } from '@/platform/validation/catalog';

import {
  createWorkshopAuthoringResolutionPreviewHttpHandlers,
} from './resolution-preview-handlers';

const origin = 'https://daoyuan.example';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });

const mocks = vi.hoisted(() => ({ read: vi.fn() }));

vi.mock('@daoyuan/editor/authoring/server/draft-resolution-preview', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/editor/authoring/server/draft-resolution-preview')>(),
  readDraftResolutionPreview: mocks.read,
}));

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aaa',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = {} as WorkshopDatabaseTransaction;
const requestIdentity = {
  readActor: vi.fn(async () => actor),
  withReadOnlyActor: vi.fn(async (
    _request: Request,
    read: (actor: WorkshopActor, transaction: WorkshopDatabaseTransaction) => Promise<unknown>,
  ): Promise<Readonly<{ actor: WorkshopActor; result: unknown }> | null> => ({
    actor,
    result: await read(actor, transaction),
  })),
};

function handlersFor(
  read: (...args: Parameters<typeof readDraftResolutionPreview>) => ReturnType<typeof readDraftResolutionPreview>,
  handlerEnvironment: Readonly<Record<string, string | undefined>> = environment,
) {
  mocks.read.mockReset().mockImplementation(read);
  return createWorkshopAuthoringResolutionPreviewHttpHandlers({
    requestIdentity: requestIdentity as unknown as WorkshopReadOnlyRequestIdentity<
      WorkshopDatabaseTransaction
    >,
    environment: handlerEnvironment,
  });
}

beforeEach(() => {
  requestIdentity.withReadOnlyActor.mockClear();
});
const readModel = Object.freeze({
  draftId,
  revision: 7,
  version: { status: 'valid' as const, value: '1.0.0' },
  resolvable: true,
  compatibleCoreVersions: ['5.2.0'],
  attempts: [{
    coreVersion: '5.2.0',
    status: 'resolved' as const,
    loadOrder: [
      { kind: 'core' as const, id: 'daoyuan.core' as const },
      {
        kind: 'package' as const,
        id: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      },
    ],
    dependencyDeclarations: [{
      declaredById: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      targetId: 'daoyuan.core',
      range: '^5.2.0',
    }],
    dependencyPath: [{
      declaredById: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      targetId: 'daoyuan.core',
      range: '^5.2.0',
    }],
  }],
  findings: [],
  replacements: { owners: [], issues: [] },
});

describe('Workshop authoring resolution preview HTTP handler', () => {
  it('returns a CAS-pinned private V1 resolver read model', async () => {
    const getResolutionPreview = vi.fn<typeof readDraftResolutionPreview>(async () => readModel);
    const handlers = handlersFor(getResolutionPreview);
    const request = new Request(
      `${origin}/workshop/api/drafts/${draftId}/resolution-preview`,
      { headers: { Origin: 'https://cross-origin.example' } },
    );

    const response = await handlers.getResolutionPreview(
      request,
      Promise.resolve({ draftId }),
    );

    expect(response.status).toBe(200);
    expectPrivateNoStore(response);
    const payload = await response.json();
    expect(payload).toEqual({
      schemaVersion: 1,
      data: readModel,
    });
    expect(requestIdentity.withReadOnlyActor).toHaveBeenCalledWith(
      request,
      expect.any(Function),
      environment,
    );
    expect(getResolutionPreview).toHaveBeenCalledWith(
      transaction, actor, draftId, workshopValidationCatalog,
    );
  });

  it('returns the graph and a structured issue instead of 422 for an invalid version', async () => {
    const invalidVersionReadModel = {
      ...readModel,
      version: {
        status: 'invalid' as const,
        value: '',
        code: 'VERSION_REQUIRED' as const,
        message: 'A release version is required',
      },
    };
    const handlers = handlersFor(async () => invalidVersionReadModel);
    const request = new Request(
      `${origin}/workshop/api/drafts/${draftId}/resolution-preview`,
    );

    const response = await handlers.getResolutionPreview(
      request,
      Promise.resolve({ draftId }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: {
        version: { status: 'invalid', code: 'VERSION_REQUIRED', value: '' },
        resolvable: true,
        attempts: [{ status: 'resolved' }],
      },
    });
  });

  it('projects an ineligible historical release as a finding', async () => {
    const snowId = `mod:pub_v1_${'a'.repeat(32)}.snow`;
    const ineligibleReadModel = {
      ...readModel,
      resolvable: false,
      compatibleCoreVersions: [],
      attempts: [],
      findings: [{
        coreVersions: ['5.2.0'],
        issue: {
          code: 'RELEASE_INELIGIBLE' as const,
          message: 'The release conflicts with a card component',
          decisionTrail: [],
          dependencyPath: [],
          packageId: snowId,
          version: '1.0.0',
          componentIds: ['daoyuan.character_creator'],
        },
      }],
    };
    const handlers = handlersFor(async () => ineligibleReadModel);

    const response = await handlers.getResolutionPreview(
      new Request(`${origin}/workshop/api/drafts/${draftId}/resolution-preview`),
      Promise.resolve({ draftId }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: ineligibleReadModel });
  });

  it('fails closed before auth and hides missing or unauthorized Drafts', async () => {
    const disabled = handlersFor(async () => null, inexactZoneFlagEnvironment);
    const request = new Request(
      `${origin}/workshop/api/drafts/${draftId}/resolution-preview`,
    );

    const disabledResponse = await disabled.getResolutionPreview(
      request,
      Promise.resolve({ draftId }),
    );

    expect(disabledResponse.status).toBe(404);
    expect(requestIdentity.withReadOnlyActor).not.toHaveBeenCalled();

    const hidden = handlersFor(async () => null);
    const hiddenResponse = await hidden.getResolutionPreview(
      request,
      Promise.resolve({ draftId }),
    );
    expect(hiddenResponse.status).toBe(404);
    await expect(hiddenResponse.text()).resolves.not.toContain(draftId);
  });

  it('strictly rejects query, body, and path shape without resolver work', async () => {
    const getResolutionPreview = vi.fn(async () => readModel);
    const handlers = handlersFor(getResolutionPreview);

    const query = await handlers.getResolutionPreview(
      new Request(`${origin}/workshop/api/drafts/${draftId}/resolution-preview?revision=7`),
      Promise.resolve({ draftId }),
    );
    const body = await handlers.getResolutionPreview(
      new Request(`${origin}/workshop/api/drafts/${draftId}/resolution-preview`, {
        method: 'POST',
        body: '{}',
      }),
      Promise.resolve({ draftId }),
    );
    const path = await handlers.getResolutionPreview(
      new Request(`${origin}/workshop/api/drafts/not-a-draft/resolution-preview`),
      Promise.resolve({ draftId: 'not-a-draft', extra: 'hidden' }),
    );

    expect(query.status).toBe(400);
    expect(body.status).toBe(400);
    expect(path.status).toBe(404);
    expect(getResolutionPreview).not.toHaveBeenCalled();
  });

  it('separates incomplete Draft data from trusted-catalog failures', async () => {
    const request = new Request(
      `${origin}/workshop/api/drafts/${draftId}/resolution-preview`,
    );
    const responseFor = (error: Error) => (
      handlersFor(async () => { throw error; }).getResolutionPreview(request, Promise.resolve({ draftId }))
    );

    const incomplete = await responseFor(new WorkshopDraftResolutionPreviewError());
    const unavailable = await responseFor(new Error('database details'));

    expect(incomplete.status).toBe(422);
    expect(unavailable.status).toBe(503);
    await expect(incomplete.text()).resolves.not.toContain('projected');
    await expect(unavailable.text()).resolves.not.toContain('database details');
  });
});
