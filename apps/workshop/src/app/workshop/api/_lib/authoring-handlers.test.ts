import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopAuthoringError,
  createBlankAuthoringDraft,
  createDraftEntry,
  parseTavernJsonImport,
  type CreatedPackageDraft,
  type SavedAuthoringDraft,
} from '@/modules/authoring/domain';
import type { WorkshopAuthoringRequestService } from '@/modules/authoring/server';
import {
  WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from '@/modules/content/domain';
import { WorkshopIdentityError } from '@/modules/identity/domain';

import {
  WORKSHOP_README_COMMAND_JSON_MAX_BYTES,
  WORKSHOP_TAVERN_IMPORT_COMMAND_JSON_MAX_BYTES,
  createWorkshopAuthoringHttpHandlers,
} from './authoring-handlers';

const origin = 'https://daoyuan.example';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: origin,
});
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abc';
const otherPackageRecordId = '01890d57-02d8-7cc1-98a1-123456789abd';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const otherDraftId = '01890d57-02d8-7cc1-98a1-123456789abf';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789ac0';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac1';
const otherEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac2';

const createdPackage: CreatedPackageDraft = {
  packageRecordId,
  packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
  workItemId,
  draftId,
  revision: 0,
};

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

function serviceWith(
  overrides: Partial<WorkshopAuthoringRequestService> = {},
): WorkshopAuthoringRequestService {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected Workshop authoring request operation');
  };
  return {
    createMod: unused,
    createDlc: unused,
    createNextVersionDraft: unused,
    getDraft: unused,
    listPackages: unused,
    saveDraft: unused,
    updateBasic: unused,
    updateRelations: unused,
    updateReadme: unused,
    createStyle: unused,
    updateStyle: unused,
    deleteStyle: unused,
    reorderStyles: unused,
    createEntry: unused,
    importEntries: unused,
    updateEntry: unused,
    convertEntry: unused,
    deleteEntry: unused,
    reorderEntries: unused,
    renameAsset: unused,
    deleteAsset: unused,
    deleteCover: unused,
    deleteUnpublishedPackage: unused,
    ...overrides,
  };
}

describe('Workshop authoring HTTP handlers', () => {
  it('checks the exact zone flag before Origin, body, service, session, or database work', async () => {
    const getRequestService = vi.fn<() => WorkshopAuthoringRequestService>();
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService,
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE',
        PUBLIC_SITE_ORIGIN: origin,
      },
    });
    const request = new Request(`${origin}/workshop/api/authoring/mods`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });

    const response = await handlers.createMod(request);

    expect(response.status).toBe(404);
    expect(request.bodyUsed).toBe(false);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it('rejects missing/foreign Origin and invalid config before consuming the body', async () => {
    const getRequestService = vi.fn<() => WorkshopAuthoringRequestService>();
    const command = {
      schemaVersion: 1,
      data: { displayName: 'Snow', slug: 'snow' },
    };
    const missingOrigin = new Request(`${origin}/workshop/api/authoring/mods`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    });
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService,
      environment,
    });

    const forbidden = await handlers.createMod(missingOrigin);
    const unavailableRequest = requestWith(
      'POST',
      '/workshop/api/authoring/mods',
      command,
    );
    const unavailable = await createWorkshopAuthoringHttpHandlers({
      getRequestService,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    }).createMod(unavailableRequest);

    expect(forbidden.status).toBe(403);
    expect(missingOrigin.bodyUsed).toBe(false);
    expect(unavailable.status).toBe(503);
    expect(unavailableRequest.bodyUsed).toBe(false);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it('creates MOD and DLC packages with stripped additive V1 fields', async () => {
    const createMod = vi.fn<WorkshopAuthoringRequestService['createMod']>(
      async () => createdPackage,
    );
    const createDlc = vi.fn<WorkshopAuthoringRequestService['createDlc']>(
      async () => ({ ...createdPackage, packageId: 'dlc:daoyuan.snow' }),
    );
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService: () => serviceWith({ createMod, createDlc }),
      environment,
    });
    const command = {
      schemaVersion: 1,
      additiveEnvelopeField: true,
      data: {
        displayName: 'Snow',
        slug: 'snow',
        attemptedType: 'dlc',
      },
    };

    const modRequest = requestWith('POST', '/workshop/api/authoring/mods', command);
    const dlcRequest = requestWith('POST', '/workshop/api/authoring/dlcs', command);
    const mod = await handlers.createMod(modRequest);
    const dlc = await handlers.createDlc(dlcRequest);

    expect(mod.status).toBe(201);
    expect(dlc.status).toBe(201);
    expect(mod.headers.get('cache-control')).toBe('private, no-store');
    await expect(mod.json()).resolves.toEqual({ schemaVersion: 1, data: createdPackage });
    const stripped = {
      schemaVersion: 1,
      data: { displayName: 'Snow', slug: 'snow' },
    };
    expect(createMod).toHaveBeenCalledWith(modRequest, stripped, environment);
    expect(createDlc).toHaveBeenCalledWith(dlcRequest, stripped, environment);
  });

  it('rejects oversized public display text before calling the authoring service', async () => {
    const createMod = vi.fn<WorkshopAuthoringRequestService['createMod']>(
      async () => createdPackage,
    );
    const updateBasic = vi.fn<WorkshopAuthoringRequestService['updateBasic']>(
      async () => saved,
    );
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService: () => serviceWith({ createMod, updateBasic }),
      environment,
    });

    const createResponse = await handlers.createMod(requestWith(
      'POST',
      '/workshop/api/authoring/mods',
      {
        schemaVersion: 1,
        data: {
          displayName: 'x'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH + 1),
          slug: 'snow',
        },
      },
    ));
    const updateResponse = await handlers.updateBasic(
      requestWith('PUT', `/workshop/api/drafts/${draftId}/basic`, {
        schemaVersion: 1,
        data: {
          draftId,
          expectedRevision: 3,
          version: '1.1.0',
          displayName: 'Snow',
          summary: 'x'.repeat(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH + 1),
        },
      }),
      parameters({ draftId }),
    );

    expect(createResponse.status).toBe(400);
    expect(updateResponse.status).toBe(400);
    expect(createMod).not.toHaveBeenCalled();
    expect(updateBasic).not.toHaveBeenCalled();
  });

  it('rejects future commands and maps authentication failures without leaks', async () => {
    const createMod = vi.fn<WorkshopAuthoringRequestService['createMod']>(async () => {
      throw new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private cookie detail');
    });
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService: () => serviceWith({ createMod }),
      environment,
    });
    const future = await handlers.createMod(requestWith(
      'POST',
      '/workshop/api/authoring/mods',
      { schemaVersion: 2, data: { displayName: 'Snow', slug: 'snow' } },
    ));
    const unauthorized = await handlers.createMod(requestWith(
      'POST',
      '/workshop/api/authoring/mods',
      { schemaVersion: 1, data: { displayName: 'Snow', slug: 'snow' } },
    ));

    expect(future.status).toBe(400);
    expect(unauthorized.status).toBe(401);
    await expect(unauthorized.text()).resolves.not.toContain('cookie');
    expect(createMod).toHaveBeenCalledTimes(1);
  });

  it('binds package mutations to the strict path identity', async () => {
    const createNextVersionDraft = vi.fn<
      WorkshopAuthoringRequestService['createNextVersionDraft']
    >(async () => ({
      ...createdPackage,
      baseReleaseId: '01890d57-02d8-7cc1-98a1-123456789ac4',
      baseVersion: '1.0.0',
    }));
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService: () => serviceWith({ createNextVersionDraft }),
      environment,
    });
    const command = {
      schemaVersion: 1,
      data: { packageRecordId },
    };

    const valid = await handlers.createNextVersion(
      requestWith('POST', `/workshop/api/authoring/packages/${packageRecordId}/next-version`, command),
      parameters({ packageRecordId }),
    );
    const mismatched = await handlers.createNextVersion(
      requestWith('POST', `/workshop/api/authoring/packages/${packageRecordId}/next-version`, command),
      parameters({ packageRecordId: otherPackageRecordId }),
    );
    const extraParameter = await handlers.createNextVersion(
      requestWith('POST', `/workshop/api/authoring/packages/${packageRecordId}/next-version`, command),
      parameters({ packageRecordId, unexpected: 'value' }),
    );

    expect(valid.status).toBe(201);
    expect(mismatched.status).toBe(400);
    expect(extraParameter.status).toBe(404);
    expect(createNextVersionDraft).toHaveBeenCalledTimes(1);
  });

  it('passes section CAS revisions and maps stale writes to 409', async () => {
    const updateBasic = vi.fn<WorkshopAuthoringRequestService['updateBasic']>(async (
      _request,
      command,
    ) => {
      const input = command as { data: { expectedRevision: number } };
      if (input.data.expectedRevision === 2) {
        throw new WorkshopAuthoringError('DRAFT_REVISION_CONFLICT', 'private DB detail');
      }
      return saved;
    });
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService: () => serviceWith({ updateBasic }),
      environment,
    });
    const body = (expectedRevision: number, addressedDraftId = draftId) => ({
      schemaVersion: 1,
      data: {
        draftId: addressedDraftId,
        expectedRevision,
        version: '1.1.0',
        displayName: 'Snow',
        summary: 'Summary',
      },
    });

    const success = await handlers.updateBasic(
      requestWith('PUT', `/workshop/api/drafts/${draftId}/basic`, body(3)),
      parameters({ draftId }),
    );
    const stale = await handlers.updateBasic(
      requestWith('PUT', `/workshop/api/drafts/${draftId}/basic`, body(2)),
      parameters({ draftId }),
    );
    const mismatch = await handlers.updateBasic(
      requestWith('PUT', `/workshop/api/drafts/${draftId}/basic`, body(3, otherDraftId)),
      parameters({ draftId }),
    );

    expect(success.status).toBe(200);
    await expect(success.json()).resolves.toEqual({ schemaVersion: 1, data: saved });
    expect(stale.status).toBe(409);
    await expect(stale.text()).resolves.not.toContain('DB');
    expect(mismatch.status).toBe(400);
    expect(updateBasic).toHaveBeenCalledTimes(2);
  });

  it('maps decoded section-size failures to a stable structured 413 response', async () => {
    const updateReadme = vi.fn<WorkshopAuthoringRequestService['updateReadme']>(async () => {
      throw new WorkshopAuthoringError(
        'AUTHORING_SECTION_TOO_LARGE',
        'private section details',
      );
    });
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService: () => serviceWith({ updateReadme }),
      environment,
    });

    const response = await handlers.updateReadme(
      requestWith('PUT', `/workshop/api/drafts/${draftId}/readme`, {
        schemaVersion: 1,
        data: { draftId, expectedRevision: 3, readme: '# Snow' },
      }),
      parameters({ draftId }),
    );

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'AUTHORING_SECTION_TOO_LARGE',
        message: 'The Workshop authoring section exceeds its content size limit',
      },
    });
  });

  it('enforces the README wire limit before service or body consumption', async () => {
    const updateReadme = vi.fn<WorkshopAuthoringRequestService['updateReadme']>(
      async () => saved,
    );
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService: () => serviceWith({ updateReadme }),
      environment,
    });
    const request = requestWith(
      'PUT',
      `/workshop/api/drafts/${draftId}/readme`,
      { schemaVersion: 1, data: { draftId, expectedRevision: 3, readme: '# Snow' } },
      { 'Content-Length': String(WORKSHOP_README_COMMAND_JSON_MAX_BYTES + 1) },
    );

    const response = await handlers.updateReadme(request, parameters({ draftId }));

    expect(response.status).toBe(413);
    expect(request.bodyUsed).toBe(false);
    expect(updateReadme).not.toHaveBeenCalled();
  });

  it('binds bounded Tavern imports to the Draft path before one service call', async () => {
    const preview = parseTavernJsonImport(JSON.stringify({
      entries: { 7: { uid: 7, comment: 'North', content: 'Snow lore' } },
    }), { mode: 'append', existingEntries: [] });
    if (!preview.canImport) throw new Error('Expected valid Tavern fixture');
    const importEntries = vi.fn<WorkshopAuthoringRequestService['importEntries']>(
      async () => saved,
    );
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService: () => serviceWith({ importEntries }),
      environment,
    });
    const command = (addressedDraftId = draftId) => ({
      schemaVersion: 1,
      data: {
        draftId: addressedDraftId,
        expectedRevision: 3,
        mode: 'append',
        entries: preview.entries,
      },
    });

    const success = await handlers.importEntries(
      requestWith('POST', `/workshop/api/drafts/${draftId}/entries/import`, command()),
      parameters({ draftId }),
    );
    const mismatch = await handlers.importEntries(
      requestWith('POST', `/workshop/api/drafts/${draftId}/entries/import`, command(otherDraftId)),
      parameters({ draftId }),
    );
    const oversizedRequest = requestWith(
      'POST',
      `/workshop/api/drafts/${draftId}/entries/import`,
      command(),
      { 'Content-Length': String(WORKSHOP_TAVERN_IMPORT_COMMAND_JSON_MAX_BYTES + 1) },
    );
    const oversized = await handlers.importEntries(
      oversizedRequest,
      parameters({ draftId }),
    );

    expect(success.status).toBe(200);
    expect(mismatch.status).toBe(400);
    expect(oversized.status).toBe(413);
    expect(oversizedRequest.bodyUsed).toBe(false);
    expect(importEntries).toHaveBeenCalledOnce();
  });

  it('binds complete entry mutations to every path identity', async () => {
    const entry = createDraftEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: 'Lore' },
      {
        entryId: () => entryId,
        regexId: () => '01890d57-02d8-4cc1-98a1-123456789ac5',
      },
    ).draft.entries[entryId];
    if (!entry) throw new Error('Expected entry fixture');
    const updateEntry = vi.fn<WorkshopAuthoringRequestService['updateEntry']>(async () => saved);
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService: () => serviceWith({ updateEntry }),
      environment,
    });

    const update = await handlers.updateEntry(
      requestWith('PUT', `/workshop/api/drafts/${draftId}/entries/${entryId}`, {
        schemaVersion: 1,
        data: { draftId, entryId, expectedRevision: 3, entry },
      }),
      parameters({ draftId, entryId }),
    );
    const mismatchedEntry = await handlers.updateEntry(
      requestWith('PUT', `/workshop/api/drafts/${draftId}/entries/${entryId}`, {
        schemaVersion: 1,
        data: { draftId, entryId: otherEntryId, expectedRevision: 3, entry },
      }),
      parameters({ draftId, entryId }),
    );
    expect(update.status).toBe(200);
    expect(mismatchedEntry.status).toBe(400);
    expect(updateEntry).toHaveBeenCalledTimes(1);
  });

  it('reconstructs the canonical CSS path and rejects path/body mismatches', async () => {
    const updateStyle = vi.fn<WorkshopAuthoringRequestService['updateStyle']>(async () => saved);
    const handlers = createWorkshopAuthoringHttpHandlers({
      getRequestService: () => serviceWith({ updateStyle }),
      environment,
    });
    const command = (path: string) => ({
      schemaVersion: 1,
      data: { draftId, expectedRevision: 3, path, content: ':root {}' },
    });

    const valid = await handlers.updateStyle(
      requestWith('PUT', `/workshop/api/drafts/${draftId}/styles/theme.css`, command('assets/theme.css')),
      parameters({ draftId, styleName: 'theme.css' }),
    );
    const mismatch = await handlers.updateStyle(
      requestWith('PUT', `/workshop/api/drafts/${draftId}/styles/theme.css`, command('assets/mobile.css')),
      parameters({ draftId, styleName: 'theme.css' }),
    );

    expect(valid.status).toBe(200);
    expect(mismatch.status).toBe(400);
    expect(updateStyle).toHaveBeenCalledTimes(1);
  });
});
