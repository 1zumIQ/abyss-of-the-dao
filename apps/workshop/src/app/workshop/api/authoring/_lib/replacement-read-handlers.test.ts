import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createInMemoryWorkshopReplacementOriginalReader,
  type WorkshopReplacementOriginalReader,
} from '@daoyuan/editor/authoring/server/replacement-originals';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopReadOnlyRequestIdentity } from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import {
  expectPrivateNoStore,
  inexactZoneFlagEnvironment,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

import { createWorkshopReplacementReadHttpHandlers } from './replacement-read-handlers';

const origin = 'https://daoyuan.example';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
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

const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.workshop_slot_1' } as const;
const regexContent = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  scriptName: 'Workshop slot 1',
  disabled: true,
  runOnEdit: false,
  findRegex: '/a/g',
  trimStrings: [],
  replaceString: 'b',
  placement: [2],
  substituteRegex: 0,
  minDepth: null,
  maxDepth: null,
  markdownOnly: false,
  promptOnly: false,
};
const memoryOriginals = createInMemoryWorkshopReplacementOriginalReader({
  'daoyuan.core': {
    '5.2.0': {
      [target.entryId]: { kind: 'regex', content: regexContent },
      'daoyuan.regex.patched_elsewhere': { replacement: true },
    },
  },
}) as WorkshopReplacementOriginalReader<WorkshopDatabaseTransaction>;

function handlersWith(
  originals: WorkshopReplacementOriginalReader<WorkshopDatabaseTransaction> = memoryOriginals,
  handlerEnvironment: Readonly<Record<string, string | undefined>> = environment,
) {
  return createWorkshopReplacementReadHttpHandlers({
    requestIdentity: requestIdentity as unknown as WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>,
    environment: handlerEnvironment,
    originals,
  });
}

function originalRequest(query: string, init?: RequestInit) {
  return new Request(`${origin}/workshop/api/drafts/${draftId}/replacement-originals?${query}`, init);
}

const params = () => Promise.resolve({ draftId });

beforeEach(() => {
  requestIdentity.withReadOnlyActor.mockClear();
});

describe('Workshop replacement original HTTP reads', () => {
  it('returns the exact original of one owner version as a private V1 read model', async () => {
    const response = await handlersWith().getReplacementOriginal(
      originalRequest(new URLSearchParams({ ...target, ownerVersion: '5.2.0' }).toString()),
      params(),
    );

    expect(response.status).toBe(200);
    expectPrivateNoStore(response);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: { target, ownerVersion: '5.2.0', kind: 'regex', content: regexContent },
    });
    expect(requestIdentity.withReadOnlyActor).toHaveBeenCalledWith(
      expect.any(Request),
      expect.any(Function),
      environment,
    );
  });

  it('lists the additions of an owner version as targets', async () => {
    const response = await handlersWith().listReplacementTargets(
      new Request(`${origin}/workshop/api/drafts/${draftId}/replacement-targets?ownerId=daoyuan.core&ownerVersion=5.2.0`),
      params(),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        ownerId: 'daoyuan.core',
        ownerVersion: '5.2.0',
        entries: [{ entryId: target.entryId, kind: 'regex', label: 'Workshop slot 1' }],
      },
    });
  });

  it.each([
    ['an unknown owner version', { ...target, ownerVersion: '9.9.9' }],
    ['a missing entry', { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.missing', ownerVersion: '5.2.0' }],
    ['a replacement target', { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.patched_elsewhere', ownerVersion: '5.2.0' }],
  ])('answers %s as an unavailable original', async (_case, query) => {
    const response = await handlersWith().getReplacementOriginal(
      originalRequest(new URLSearchParams(query).toString()),
      params(),
    );

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: { code: 'REPLACEMENT_ORIGINAL_UNAVAILABLE' },
    });
  });

  it('fails closed on a read outage without exposing its details', async () => {
    const failing: WorkshopReplacementOriginalReader<WorkshopDatabaseTransaction> = {
      read: async () => { throw new Error('registry fetch detail'); },
      listTargets: async () => { throw new Error('registry fetch detail'); },
    };

    const response = await handlersWith(failing).getReplacementOriginal(
      originalRequest(new URLSearchParams({ ...target, ownerVersion: '5.2.0' }).toString()),
      params(),
    );

    expect(response.status).toBe(503);
    await expect(response.text()).resolves.not.toContain('registry fetch detail');
  });

  it('strictly rejects query, method and path shape before reading', async () => {
    const read = vi.fn(memoryOriginals.read);
    const handlers = handlersWith({ ...memoryOriginals, read });
    const valid = new URLSearchParams({ ...target, ownerVersion: '5.2.0' }).toString();

    const responses = await Promise.all([
      handlers.getReplacementOriginal(originalRequest(`entryId=${target.entryId}&ownerVersion=5.2.0`), params()),
      handlers.getReplacementOriginal(originalRequest(`${valid}&extra=1`), params()),
      handlers.getReplacementOriginal(originalRequest(`${valid}&ownerVersion=5.2.0`), params()),
      handlers.getReplacementOriginal(originalRequest(`${valid.replace('5.2.0', 'latest')}`), params()),
      handlers.getReplacementOriginal(originalRequest(valid, { method: 'POST', body: '{}' }), params()),
      handlers.getReplacementOriginal(originalRequest(valid), Promise.resolve({ draftId: 'not-a-draft' })),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([400, 400, 400, 400, 400, 404]);
    expect(read).not.toHaveBeenCalled();
    expect(requestIdentity.withReadOnlyActor).not.toHaveBeenCalled();
  });

  it('is hidden while the Workshop zone is not exactly enabled', async () => {
    const response = await handlersWith(memoryOriginals, inexactZoneFlagEnvironment).listReplacementTargets(
      new Request(`${origin}/workshop/api/drafts/${draftId}/replacement-targets?ownerId=daoyuan.core&ownerVersion=5.2.0`),
      params(),
    );

    expect(response.status).toBe(404);
    expect(requestIdentity.withReadOnlyActor).not.toHaveBeenCalled();
  });
});
