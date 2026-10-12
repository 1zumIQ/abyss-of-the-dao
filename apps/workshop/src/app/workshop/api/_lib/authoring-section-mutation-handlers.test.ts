import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopAuthoringError } from '@/modules/authoring/domain/contracts';
import {
  parseTavernJsonImport,
  WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES,
} from '@/modules/authoring/domain/tavern-json-import';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopProfileMutation } from '@/modules/identity/server/profile-persistence';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';

import {
  WORKSHOP_README_COMMAND_JSON_MAX_BYTES,
  WORKSHOP_TAVERN_IMPORT_COMMAND_JSON_MAX_BYTES,
} from './authoring-mutation-http';
import { createWorkshopSectionMutationHttpHandlers } from './authoring-section-mutation-handlers';

const operations = vi.hoisted(() => ({
  updateBasic: vi.fn<typeof import('@/modules/authoring/server/section-mutations').updateWorkshopDraftBasic>(),
  importEntries: vi.fn<typeof import('@/modules/authoring/server/section-mutations').importWorkshopDraftEntries>(),
  deleteEntries: vi.fn<typeof import('@/modules/authoring/server/section-mutations').deleteWorkshopDraftEntries>(),
  disableEntryRecursion: vi.fn<typeof import('@/modules/authoring/server/section-mutations').disableWorkshopDraftEntryRecursion>(),
}));

vi.mock('@/modules/authoring/server/section-mutations', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/authoring/server/section-mutations')>(),
  updateWorkshopDraftBasic: operations.updateBasic,
  importWorkshopDraftEntries: operations.importEntries,
  deleteWorkshopDraftEntries: operations.deleteEntries,
  disableWorkshopDraftEntryRecursion: operations.disableEntryRecursion,
}));

const origin = 'https://daoyuan.example';
const environment = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true', PUBLIC_SITE_ORIGIN: origin };
const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aaa',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = {} as WorkshopDatabaseTransaction;
const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac0';
const saved = { draftId, revision: 4, changed: true, payloadBytes: 2_048 };

function requestWith(method: string, suffix: string, data: unknown, headers: HeadersInit = {}, schemaVersion = 1) {
  return new Request(`${origin}/workshop/api/drafts/${draftId}${suffix}`, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: origin, 'Sec-Fetch-Site': 'same-origin', ...headers },
    body: JSON.stringify({ schemaVersion, data }),
  });
}

function requestIdentity(): WorkshopRequestIdentity<WorkshopDatabaseTransaction> {
  return {
    readActor: vi.fn(async () => actor),
    withExistingActor: vi.fn(async () => null),
    async withMutationActor<Result>(
      _request: Request,
      mutation: WorkshopProfileMutation<WorkshopDatabaseTransaction, Result>,
    ) {
      const decision = await mutation(actor, transaction);
      if (decision.status === 'rollback') throw decision.error;
      return { actor, created: false, lookupKeyRotated: false, result: decision.value };
    },
  };
}

const handlers = () => createWorkshopSectionMutationHttpHandlers({ requestIdentity: requestIdentity(), environment });
const parameters = () => Promise.resolve({ draftId });

beforeEach(() => {
  for (const operation of Object.values(operations)) operation.mockReset().mockResolvedValue(saved);
});

describe('Workshop section-mutation HTTP handlers', () => {
  it.each([
    { operation: 'updateBasic', method: 'PUT', suffix: '/basic', data: { expectedRevision: 3, version: '1.1.0', displayName: 'Snow', summary: 'Summary', tags: ['story'] } },
    { operation: 'importEntries', method: 'POST', suffix: '/entries/import', data: { expectedRevision: 3, mode: 'append', entries: parseTavernJsonImport(JSON.stringify({ entries: { 7: { uid: 7, comment: 'North', content: 'Snow lore' } } }), { mode: 'append', existingEntries: [] }).entries } },
    { operation: 'deleteEntries', method: 'DELETE', suffix: '/entries', data: { expectedRevision: 3, entryIds: Array.from({ length: WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES }, (_, index) => `entry_01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`) } },
    { operation: 'disableEntryRecursion', method: 'POST', suffix: '/entries/recursion', data: { expectedRevision: 3 } },
  ] as const)('assembles $operation from its path and body and returns the committed Draft', async ({
    operation, method, suffix, data,
  }) => {
    const response = await handlers()[operation](
      requestWith(method, suffix, { ...data, optionalUnknown: 'ignored' }), parameters(),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: saved });
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(operations[operation]).toHaveBeenCalledExactlyOnceWith(actor, transaction, {
      schemaVersion: 1, data: { ...data, draftId },
    });
  });

  it.each([
    { operation: 'updateReadme', method: 'PUT', suffix: '/readme', data: { expectedRevision: 3, readme: '# Snow' }, limit: WORKSHOP_README_COMMAND_JSON_MAX_BYTES },
    { operation: 'importEntries', method: 'POST', suffix: '/entries/import', data: { expectedRevision: 3, mode: 'append', entries: [] }, limit: WORKSHOP_TAVERN_IMPORT_COMMAND_JSON_MAX_BYTES },
  ] as const)('enforces the wire limit for $operation before body consumption or identity mutation', async ({
    operation, method, suffix, data, limit,
  }) => {
    const identity = requestIdentity();
    const mutation = vi.spyOn(identity, 'withMutationActor');
    const handler = createWorkshopSectionMutationHttpHandlers({ requestIdentity: identity, environment });
    const request = requestWith(method, suffix, data, { 'Content-Length': String(limit + 1) });

    expect((await handler[operation](request, parameters())).status).toBe(413);
    expect(request.bodyUsed).toBe(false);
    expect(mutation).not.toHaveBeenCalled();
  });

  it.each([
    { operation: 'deleteEntry', method: 'DELETE', suffix: '/entries/not-an-entry', data: { expectedRevision: 3 }, locatorField: 'entryId', locatorValue: 'not-an-entry' },
    { operation: 'updateStyle', method: 'PUT', suffix: '/styles/Theme.css', data: { expectedRevision: 3, content: ':root {}' }, locatorField: 'styleName', locatorValue: 'Theme.css' },
  ] as const)('rejects an invalid route locator for $operation before mutation', async ({
    operation, method, suffix, data, locatorField, locatorValue,
  }) => {
    const identity = requestIdentity();
    const mutation = vi.spyOn(identity, 'withMutationActor');
    const handler = createWorkshopSectionMutationHttpHandlers({ requestIdentity: identity, environment });

    const routeLocator = { draftId, [locatorField]: locatorValue };
    expect((await handler[operation](requestWith(method, suffix, data), Promise.resolve(routeLocator))).status).toBe(404);
    expect(mutation).not.toHaveBeenCalled();
  });

  it.each([
    ['empty selection', { expectedRevision: 3, entryIds: [] }],
    ['duplicate identities', { expectedRevision: 3, entryIds: [entryId, entryId] }],
    ['invalid identity', { expectedRevision: 3, entryIds: ['not-an-entry'] }],
    ['missing selection', { expectedRevision: 3 }],
    ['invalid revision', { expectedRevision: -1, entryIds: [entryId] }],
  ])('rejects a collection deletion with %s before mutation', async (_label, data) => {
    const identity = requestIdentity();
    const mutation = vi.spyOn(identity, 'withMutationActor');
    const handler = createWorkshopSectionMutationHttpHandlers({ requestIdentity: identity, environment });

    expect((await handler.deleteEntries(requestWith('DELETE', '/entries', data), parameters())).status).toBe(400);
    expect(mutation).not.toHaveBeenCalled();
  });

  it('rejects a future command version before mutation', async () => {
    const response = await handlers().deleteEntries(
      requestWith('DELETE', '/entries', { expectedRevision: 3, entryIds: [entryId] }, {}, 2),
      parameters(),
    );
    expect(response.status).toBe(400);
    expect(operations.deleteEntries).not.toHaveBeenCalled();
  });

  it('maps a stale operation failure to the private revision conflict response', async () => {
    operations.deleteEntries.mockRejectedValueOnce(new WorkshopAuthoringError('DRAFT_REVISION_CONFLICT', 'private DB detail'));
    const response = await handlers().deleteEntries(
      requestWith('DELETE', '/entries', { expectedRevision: 3, entryIds: [entryId] }), parameters(),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ data: { code: 'DRAFT_REVISION_CONFLICT', message: expect.not.stringContaining('private DB detail') } });
  });

  it('rejects a recursion closure without a revision before invoking the operation', async () => {
    expect((await handlers().disableEntryRecursion(
      requestWith('POST', '/entries/recursion', {}), parameters(),
    )).status).toBe(400);
    expect(operations.disableEntryRecursion).not.toHaveBeenCalled();
  });
});
