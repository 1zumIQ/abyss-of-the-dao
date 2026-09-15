import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopAuthoringError,
  type SavedAuthoringDraft,
} from '@/modules/authoring/domain/contracts';
import {
  parseTavernJsonImport,
  WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES,
} from '@/modules/authoring/domain/tavern-json-import';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';

import {
  WORKSHOP_README_COMMAND_JSON_MAX_BYTES,
  WORKSHOP_TAVERN_IMPORT_COMMAND_JSON_MAX_BYTES,
} from './authoring-mutation-http';
import { createWorkshopSectionMutationHttpHandlers } from './authoring-section-mutation-handlers';

const origin = 'https://daoyuan.example';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: origin,
});
const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aaa',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const entryIds = [
  'entry_01890d57-02d8-7cc1-98a1-123456789ac0',
  'entry_01890d57-02d8-7cc1-98a1-123456789ac1',
];
const saved: SavedAuthoringDraft = {
  draftId,
  revision: 4,
  changed: true,
  payloadBytes: 2_048,
};

function requestWith(
  method: string,
  pathname: string,
  body: unknown,
  headers: HeadersInit = {},
): Request {
  return new Request(`${origin}${pathname}`, {
    method,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Origin: origin,
      'Sec-Fetch-Site': 'same-origin',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function parameters(values: Readonly<Record<string, string>>) {
  return Promise.resolve(values);
}

function requestIdentity(
  result: SavedAuthoringDraft = saved,
  error?: unknown,
): WorkshopRequestIdentity<WorkshopDatabaseTransaction> & Readonly<{
  mutationCalls: () => number;
}> {
  let mutationCallCount = 0;
  return {
    readActor: vi.fn(async () => actor),
    withExistingActor: vi.fn(async () => null),
    async withMutationActor<Result>() {
      mutationCallCount += 1;
      if (error) throw error;
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: result as Result,
      };
    },
    mutationCalls: () => mutationCallCount,
  };
}

describe('Workshop section-mutation HTTP handlers', () => {
  it('returns the saved Draft and maps a stale write to 409', async () => {
    const body = {
      schemaVersion: 1,
      data: {
        expectedRevision: 3,
        version: '1.1.0',
        displayName: 'Snow',
        summary: 'Summary',
        tags: ['story'],
      },
    };
    const successful = createWorkshopSectionMutationHttpHandlers({
      requestIdentity: requestIdentity(),
      environment,
    });
    const stale = createWorkshopSectionMutationHttpHandlers({
      requestIdentity: requestIdentity(
        saved,
        new WorkshopAuthoringError('DRAFT_REVISION_CONFLICT', 'private DB detail'),
      ),
      environment,
    });

    const successResponse = await successful.updateBasic(
      requestWith('PUT', `/workshop/api/drafts/${draftId}/basic`, body),
      parameters({ draftId }),
    );
    const staleResponse = await stale.updateBasic(
      requestWith('PUT', `/workshop/api/drafts/${draftId}/basic`, body),
      parameters({ draftId }),
    );

    expect(successResponse.status).toBe(200);
    await expect(successResponse.json()).resolves.toEqual({
      schemaVersion: 1,
      data: saved,
    });
    expect(staleResponse.status).toBe(409);
  });

  it('enforces the README wire limit before body consumption or identity mutation', async () => {
    const identity = requestIdentity();
    const handlers = createWorkshopSectionMutationHttpHandlers({
      requestIdentity: identity,
      environment,
    });
    const currentRequest = requestWith(
      'PUT',
      `/workshop/api/drafts/${draftId}/readme`,
      { schemaVersion: 1, data: { expectedRevision: 3, readme: '# Snow' } },
      { 'Content-Length': String(WORKSHOP_README_COMMAND_JSON_MAX_BYTES + 1) },
    );

    const response = await handlers.updateReadme(currentRequest, parameters({ draftId }));

    expect(response.status).toBe(413);
    expect(currentRequest.bodyUsed).toBe(false);
    expect(identity.mutationCalls()).toBe(0);
  });

  it('accepts a bounded Tavern import and rejects an oversized request', async () => {
    const identity = requestIdentity();
    const handlers = createWorkshopSectionMutationHttpHandlers({
      requestIdentity: identity,
      environment,
    });
    const preview = parseTavernJsonImport(JSON.stringify({
      entries: { 7: { uid: 7, comment: 'North', content: 'Snow lore' } },
    }), { mode: 'append', existingEntries: [] });
    if (!preview.canImport) throw new Error('Expected a valid Tavern import fixture');
    const body = {
      schemaVersion: 1,
      data: {
        expectedRevision: 3,
        mode: 'append',
        entries: preview.entries,
      },
    };

    const response = await handlers.importEntries(
      requestWith('POST', `/workshop/api/drafts/${draftId}/entries/import`, body),
      parameters({ draftId }),
    );
    const oversized = await handlers.importEntries(
      requestWith(
        'POST',
        `/workshop/api/drafts/${draftId}/entries/import`,
        body,
        { 'Content-Length': String(WORKSHOP_TAVERN_IMPORT_COMMAND_JSON_MAX_BYTES + 1) },
      ),
      parameters({ draftId }),
    );

    expect(response.status).toBe(200);
    expect(oversized.status).toBe(413);
    expect(identity.mutationCalls()).toBe(1);
  });

  it('rejects an invalid entry identity before opening an identity mutation', async () => {
    const identity = requestIdentity();
    const handlers = createWorkshopSectionMutationHttpHandlers({
      requestIdentity: identity,
      environment,
    });

    const response = await handlers.deleteEntry(
      requestWith(
        'DELETE',
        `/workshop/api/drafts/${draftId}/entries/not-an-entry`,
        { schemaVersion: 1, data: { expectedRevision: 3 } },
      ),
      parameters({ draftId, entryId: 'not-an-entry' }),
    );

    expect(response.status).toBe(404);
    expect(identity.mutationCalls()).toBe(0);
  });

  it('rejects a non-canonical CSS route name before opening an identity mutation', async () => {
    const identity = requestIdentity();
    const handlers = createWorkshopSectionMutationHttpHandlers({
      requestIdentity: identity,
      environment,
    });

    const response = await handlers.updateStyle(
      requestWith(
        'PUT',
        `/workshop/api/drafts/${draftId}/styles/Theme.css`,
        { schemaVersion: 1, data: { expectedRevision: 3, content: ':root {}' } },
      ),
      parameters({ draftId, styleName: 'Theme.css' }),
    );

    expect(response.status).toBe(404);
    expect(identity.mutationCalls()).toBe(0);
  });

  it('accepts one collection deletion for a full import and returns the saved Draft', async () => {
    const identity = requestIdentity();
    const handlers = createWorkshopSectionMutationHttpHandlers({
      requestIdentity: identity,
      environment,
    });
    const importedEntryIds = Array.from({ length: WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES },
      (_, index) => `entry_01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`);

    const response = await handlers.deleteEntries(
      requestWith('DELETE', `/workshop/api/drafts/${draftId}/entries`, {
        schemaVersion: 1,
        data: { expectedRevision: 3, entryIds: importedEntryIds, optionalUnknown: 'ignored' },
      }),
      parameters({ draftId }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: saved });
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(identity.mutationCalls()).toBe(1);
  });

  it.each([
    ['empty selection', { schemaVersion: 1, data: { expectedRevision: 3, entryIds: [] } }],
    ['duplicate identities', {
      schemaVersion: 1, data: { expectedRevision: 3, entryIds: [entryIds[0], entryIds[0]] },
    }],
    ['invalid identity', {
      schemaVersion: 1, data: { expectedRevision: 3, entryIds: ['not-an-entry'] },
    }],
    ['missing selection', { schemaVersion: 1, data: { expectedRevision: 3 } }],
    ['invalid revision', { schemaVersion: 1, data: { expectedRevision: -1, entryIds } }],
    ['future version', { schemaVersion: 2, data: { expectedRevision: 3, entryIds } }],
    ['unversioned body', { expectedRevision: 3, entryIds }],
  ])('rejects a collection deletion with %s before identity mutation', async (_label, body) => {
    const identity = requestIdentity();
    const handlers = createWorkshopSectionMutationHttpHandlers({
      requestIdentity: identity,
      environment,
    });

    const response = await handlers.deleteEntries(
      requestWith('DELETE', `/workshop/api/drafts/${draftId}/entries`, body),
      parameters({ draftId }),
    );

    expect(response.status).toBe(400);
    expect(identity.mutationCalls()).toBe(0);
  });

  it('maps a stale collection deletion to the existing revision conflict response', async () => {
    const handlers = createWorkshopSectionMutationHttpHandlers({
      requestIdentity: requestIdentity(
        saved,
        new WorkshopAuthoringError('DRAFT_REVISION_CONFLICT', 'private DB detail'),
      ),
      environment,
    });

    const response = await handlers.deleteEntries(
      requestWith('DELETE', `/workshop/api/drafts/${draftId}/entries`, {
        schemaVersion: 1, data: { expectedRevision: 3, entryIds },
      }),
      parameters({ draftId }),
    );

    expect(response.status).toBe(409);
    await expect(response.text()).resolves.not.toContain('private DB detail');
  });

  it('accepts an entry recursion closure without entry identities and returns the saved Draft', async () => {
    const identity = requestIdentity();
    const handlers = createWorkshopSectionMutationHttpHandlers({
      requestIdentity: identity,
      environment,
    });

    const response = await handlers.disableEntryRecursion(
      requestWith('POST', `/workshop/api/drafts/${draftId}/entries/recursion`, {
        schemaVersion: 1,
        data: { expectedRevision: 3, optionalUnknown: 'ignored' },
      }),
      parameters({ draftId }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: saved });
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(identity.mutationCalls()).toBe(1);
  });

  it.each([
    ['missing revision', { schemaVersion: 1, data: {} }],
    ['invalid revision', { schemaVersion: 1, data: { expectedRevision: -1 } }],
    ['future version', { schemaVersion: 2, data: { expectedRevision: 3 } }],
    ['unversioned body', { expectedRevision: 3 }],
  ])('rejects an entry recursion closure with %s before identity mutation', async (_label, body) => {
    const identity = requestIdentity();
    const handlers = createWorkshopSectionMutationHttpHandlers({
      requestIdentity: identity,
      environment,
    });

    const response = await handlers.disableEntryRecursion(
      requestWith('POST', `/workshop/api/drafts/${draftId}/entries/recursion`, body),
      parameters({ draftId }),
    );

    expect(response.status).toBe(400);
    expect(identity.mutationCalls()).toBe(0);
  });
});
