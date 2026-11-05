import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import {
  parseTavernJsonImport,
  WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES,
} from '@daoyuan/editor/domain/tavern-json-import';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopProfileMutation } from '@daoyuan/workshop-governance/identity/server';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import {
  WORKSHOP_README_COMMAND_JSON_MAX_BYTES,
  WORKSHOP_TAVERN_IMPORT_COMMAND_JSON_MAX_BYTES,
} from './mutation-http';
import { createWorkshopSectionMutationHttpHandlers } from './section-mutation-handlers';

const operations = vi.hoisted(() => ({
  updateBasic: vi.fn<typeof import('@daoyuan/editor/authoring/server/section-mutations').updateWorkshopDraftBasic>(),
  createEntry: vi.fn<typeof import('@daoyuan/editor/authoring/server/section-mutations').createWorkshopDraftEntry>(),
  importEntries: vi.fn<typeof import('@daoyuan/editor/authoring/server/section-mutations').importWorkshopDraftEntries>(),
  deleteEntries: vi.fn<typeof import('@daoyuan/editor/authoring/server/section-mutations').deleteWorkshopDraftEntries>(),
  disableEntryRecursion: vi.fn<typeof import('@daoyuan/editor/authoring/server/section-mutations').disableWorkshopDraftEntryRecursion>(),
}));

vi.mock('@daoyuan/editor/authoring/server/section-mutations', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/editor/authoring/server/section-mutations')>(),
  updateWorkshopDraftBasic: operations.updateBasic,
  createWorkshopDraftEntry: operations.createEntry,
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
  operations.createEntry.mockReset().mockResolvedValue({ ...saved, entryId });
  operations.updateBasic.mockReset().mockResolvedValue(saved);
  operations.importEntries.mockReset().mockResolvedValue(saved);
  operations.deleteEntries.mockReset().mockResolvedValue(saved);
  operations.disableEntryRecursion.mockReset().mockResolvedValue(saved);
});

afterEach(() => installWorkshopFailureReporter(() => undefined));

describe('Workshop section-mutation HTTP handlers', () => {
  it('keeps the basic-save operation on an early configuration failure', async () => {
    const reports: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      if (report) reports.push(report);
      return report;
    });
    const identity = requestIdentity();
    const mutation = vi.spyOn(identity, 'withMutationActor');
    const handler = createWorkshopSectionMutationHttpHandlers({
      requestIdentity: identity,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    });
    const request = requestWith('PUT', '/basic', {});

    const response = await handler.updateBasic(request, parameters());

    expect(response.status).toBe(503);
    expect(request.bodyUsed).toBe(false);
    expect(mutation).not.toHaveBeenCalled();
    expect(operations.updateBasic).not.toHaveBeenCalled();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      operation: 'updateBasic',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      error: { phase: 'mutation_boundary', classification: 'configuration' },
    });
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
  });

  it.each(['updateBasic', 'createEntry'] as const)(
    'reports an invalid %s response after commit without retrying the mutation',
    async (operation) => {
      const reports: SanitizedWorkshopFailure[] = [];
      installWorkshopFailureReporter((error, context) => {
        const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
        if (report) reports.push(report);
        return report;
      });
      let committed = false;
      if (operation === 'updateBasic') {
        operations.updateBasic.mockImplementationOnce(async () => {
          committed = true;
          return { ...saved, revision: -1 };
        });
      } else {
        operations.createEntry.mockImplementationOnce(async () => {
          committed = true;
          return { ...saved, revision: -1, entryId };
        });
      }
      const response = operation === 'updateBasic'
        ? await handlers().updateBasic(requestWith('PUT', '/basic', {
          expectedRevision: 3, version: '1.1.0', displayName: 'Snow', summary: 'Summary', tags: [],
        }), parameters())
        : await handlers().createEntry(requestWith('POST', '/entries', {
          expectedRevision: 3, type: 'worldbook', label: 'North',
        }), parameters());

      expect(committed).toBe(true);
      expect(operations[operation]).toHaveBeenCalledTimes(1);
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toMatchObject({ data: { code: 'SERVICE_UNAVAILABLE' } });
      expect(reports).toHaveLength(1);
      expect(reports[0]).toMatchObject({
        operation: operation === 'createEntry' ? 'create_entry' : 'updateBasic',
        error: { phase: 'response_projection', classification: 'schema_validation' },
      });
      expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
    },
  );

  it('reports the compared operands of a rejected Draft check without its hashes', async () => {
    const reports: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      if (report) reports.push(report);
      return report;
    });
    operations.updateBasic.mockRejectedValueOnce(new WorkshopAuthoringError(
      'DRAFT_REVISION_CONFLICT', 'stale', {
        check: { reason: 'revision_stale', expected: { revision: 3 }, observed: { revision: 5 } },
      },
    ));
    operations.deleteEntries.mockRejectedValueOnce(new WorkshopAuthoringError(
      'DRAFT_DATA_INVALID', 'changed', {
        check: {
          reason: 'content_changed_before_lock',
          expected: { revision: 3, contentHash: 'a'.repeat(64), payloadBytes: 10 },
          observed: { revision: 3, contentHash: 'b'.repeat(64), payloadBytes: 12 },
        },
      },
    ));
    const basic = { expectedRevision: 3, version: '1.1.0', displayName: 'Snow', summary: 'Summary', tags: ['story'] };

    expect((await handlers().updateBasic(requestWith('PUT', '/basic', basic), parameters())).status).toBe(409);
    expect((await handlers().deleteEntries(
      requestWith('DELETE', '/entries', { expectedRevision: 3, entryIds: [entryId] }), parameters(),
    )).status).toBe(503);

    expect(reports).toEqual([
      expect.objectContaining({
        level: 'warning',
        httpCode: 'DRAFT_REVISION_CONFLICT',
        error: expect.objectContaining({
          kind: 'WorkshopAuthoringCheck',
          reason: 'revision_stale',
          counters: { expected_revision: 3, observed_revision: 5 },
        }),
      }),
      expect.objectContaining({
        level: 'error',
        httpCode: 'DRAFT_DATA_INVALID',
        error: expect.objectContaining({
          reason: 'content_changed_before_lock',
          counters: {
            expected_revision: 3, expected_payloadBytes: 10,
            observed_revision: 3, observed_payloadBytes: 12,
          },
        }),
      }),
    ]);
    // Hashes stay on the thrown error for the exception record, not in the projection.
    expect(JSON.stringify(reports)).not.toMatch(/a{64}|b{64}/u);
  });

  it('still answers and reports a failure whose cause accessor throws', async () => {
    const reports: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      if (report) reports.push(report);
      return report;
    });
    const hostile = new Error('hostile cause');
    Object.defineProperty(hostile, 'cause', { get() { throw new Error('cause getter'); } });
    operations.updateBasic.mockRejectedValueOnce(hostile);
    const basic = { expectedRevision: 3, version: '1.1.0', displayName: 'Snow', summary: 'Summary', tags: ['story'] };

    const response = await handlers().updateBasic(requestWith('PUT', '/basic', basic), parameters());

    expect(response.status).toBe(503);
    expect(reports).toEqual([expect.objectContaining({ httpCode: 'SERVICE_UNAVAILABLE' })]);
  });

  it('classifies a persistence outage without exposing driver details', async () => {
    let report: SanitizedWorkshopFailure | null = null;
    installWorkshopFailureReporter((error, context) => {
      report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      return report;
    });
    const error = Object.assign(
      new Error('secret database URL and SQL'), { code: '08006' },
    );
    operations.deleteEntries.mockRejectedValueOnce(error);

    const response = await handlers().deleteEntries(
      requestWith('DELETE', '/entries', { expectedRevision: 3, entryIds: [entryId] }), parameters(),
    );

    expect(response.status).toBe(503);
    expect(report).toMatchObject({
      operation: 'deleteEntries',
      error: { phase: 'draft_persistence', classification: 'database_connection', code: '08006' },
    });
    expect(JSON.stringify(report)).not.toContain(error.message);
  });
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
    }, ...(operation === 'importEntries' ? [{ entryContent: expect.any(Function) }] : []));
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

  it('accepts script commands only in entry command v2 at entry-content 2, with no Editor availability gate', async () => {
    const created = await handlers().createEntry(
      requestWith('POST', '/entries', {
        expectedRevision: 3, contentVersion: 2, type: 'script', label: 'Round counter',
      }, {}, 2),
      parameters(),
    );
    expect(created.status).toBe(201);
    expect(operations.createEntry).toHaveBeenCalledExactlyOnceWith(actor, transaction, {
      schemaVersion: 2,
      data: { expectedRevision: 3, contentVersion: 2, type: 'script', label: 'Round counter', draftId },
    });

    const preview = parseTavernJsonImport(JSON.stringify({
      type: 'script', name: 'Round counter', content: 'export const rounds = 0;',
    }), { mode: 'append', existingEntries: [], scriptEditingEnabled: true });
    expect(preview.canImport).toBe(true);
    const imported = await handlers().importEntries(
      requestWith('POST', '/entries/import', {
        expectedRevision: 3, contentVersion: 2, mode: 'append', entries: preview.entries,
      }, {}, 2),
      parameters(),
    );
    expect(imported.status).toBe(200);
    expect(operations.importEntries).toHaveBeenCalledExactlyOnceWith(actor, transaction, {
      schemaVersion: 2,
      data: { expectedRevision: 3, contentVersion: 2, mode: 'append', entries: preview.entries, draftId },
    }, { entryContent: expect.any(Function) });

    operations.createEntry.mockClear();
    operations.importEntries.mockClear();
    const legacyCreate = await handlers().createEntry(
      requestWith('POST', '/entries', { expectedRevision: 3, type: 'script', label: 'Round counter' }),
      parameters(),
    );
    const legacyImport = await handlers().importEntries(
      requestWith('POST', '/entries/import', { expectedRevision: 3, mode: 'append', entries: preview.entries }),
      parameters(),
    );
    const scriptAtContentVersion1 = await handlers().createEntry(
      requestWith('POST', '/entries', {
        expectedRevision: 3, contentVersion: 1, type: 'script', label: 'Round counter',
      }, {}, 2),
      parameters(),
    );
    expect([legacyCreate.status, legacyImport.status, scriptAtContentVersion1.status]).toEqual([400, 400, 400]);
    expect(operations.createEntry).not.toHaveBeenCalled();
    expect(operations.importEntries).not.toHaveBeenCalled();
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
