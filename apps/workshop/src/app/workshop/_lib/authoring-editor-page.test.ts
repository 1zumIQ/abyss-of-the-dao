import { notFound, redirect } from 'next/navigation';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopDraftEditorSection } from '@daoyuan/editor/authoring/domain';
import { WorkshopAuthoringReadModelError } from '@daoyuan/editor/authoring/server/read-model';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { recordFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { loadEditorPageBundle } from './authoring-editor-page';

const operations = vi.hoisted(() => ({
  read: vi.fn<typeof import('@daoyuan/editor/authoring/server/editor-query').readAuthoringEditorPageBundle>(),
  identity: vi.fn<typeof import('@/app/workshop/_lib/private-page-request').workshopPageRequestIdentity.withReadOnlyActor>(),
}));

vi.mock('@daoyuan/editor/authoring/server/editor-query', () => ({
  readAuthoringEditorPageBundle: operations.read,
}));
vi.mock('@/app/workshop/_lib/private-page-request', async (original) => ({
  ...await original<typeof import('@/app/workshop/_lib/private-page-request')>(),
  workshopPageRequestIdentity: { withReadOnlyActor: operations.identity },
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aaa',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = {} as WorkshopDatabaseTransaction;
let reports: SanitizedWorkshopFailure[];

beforeEach(() => {
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
  operations.read.mockReset().mockResolvedValue(null);
  operations.identity.mockReset().mockImplementation(async (_request, callback) => ({
    actor,
    result: await callback(actor, transaction, new AbortController().signal),
  }));
  reports = [];
  installWorkshopFailureReporter((error, context) => {
    const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
    if (report) reports.push(report);
    return report;
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  installWorkshopFailureReporter(() => undefined);
});

describe('Workshop draft editor page failure reporting', () => {
  it('reports the authoring read operation with owner diagnostics and rethrows the original exception', async () => {
    const error = new WorkshopAuthoringReadModelError(
      'AUTHORING_READ_MODEL_INTEGRITY_FAILED', 'private malformed draft',
    );
    operations.read.mockRejectedValue(error);

    await expect(loadEditorPageBundle('draft-id', 'basic')).rejects.toBe(error);
    expect(reports).toMatchObject([{
      boundary: 'next-request', subsystem: 'authoring', operation: 'read_draft_editor_page',
      routeType: 'render', method: 'GET',
      error: {
        kind: 'WorkshopAuthoringReadModelError', code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED',
        phase: 'draft_read', durationMs: expect.any(Number),
      },
    }]);
    expect(JSON.stringify(reports)).not.toContain('private malformed draft');
  });

  it('reports why a shell shows its validation evidence as unavailable', async () => {
    const error = new WorkshopAuthoringReadModelError(
      'AUTHORING_READ_MODEL_INTEGRITY_FAILED', 'private malformed report',
    );
    const shell = { section: 'shell' } as Awaited<ReturnType<typeof operations.read>>;
    operations.read.mockImplementation(async (_transaction, _actor, _draftId, _request, options) => {
      options.reportValidationUnavailable?.(error);
      return shell;
    });

    await expect(loadEditorPageBundle('draft-id', 'shell')).resolves.toBe(shell);
    expect(reports).toMatchObject([{
      boundary: 'next-request', subsystem: 'authoring', operation: 'read_editor_validation_evidence',
      routeType: 'render', method: 'GET',
      error: { kind: 'WorkshopAuthoringReadModelError', code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED' },
    }]);
    expect(JSON.stringify(reports)).not.toContain('private malformed report');
  });

  it('preserves identity-read diagnostics before the editor query', async () => {
    const error = Object.assign(new Error('private identity connection'), { code: 'ECONNRESET' });
    recordFailurePhase(error, 'profile_prepare', 3);
    operations.identity.mockRejectedValue(error);

    await expect(loadEditorPageBundle('draft-id', 'shell')).rejects.toBe(error);
    expect(reports[0]?.error).toMatchObject({
      phase: 'profile_prepare', classification: 'network_connection', code: 'ECONNRESET',
    });
  });

  it.each([notFound, () => redirect('/workshop')])(
    'leaves framework navigation control flow unreported %#', async (navigate) => {
      operations.read.mockImplementation(async () => navigate());

      await expect(loadEditorPageBundle('draft-id', 'basic')).rejects.toBeDefined();
      expect(reports).toEqual([]);
    },
  );

  it('returns an inaccessible draft without reporting a failure', async () => {
    await expect(loadEditorPageBundle('draft-id', 'basic')).resolves.toBeNull();
    expect(reports).toEqual([]);
  });
});

describe('Workshop draft editor authoring-mode redirect', () => {
  const draftId = '01890d57-02d8-7cc1-98a1-123456789a01';
  const basicPath = `/workshop/drafts/${draftId}/basic`;

  function readsRedirect(redirectSection: WorkshopDraftEditorSection | null) {
    operations.read.mockImplementation(async (_transaction, _actor, _draftId, page) => (
      page.section === 'shell' ? { section: page.section } : { section: page.section, redirectSection }
    ) as never);
  }

  it.each(['basic', 'entries', 'opening-presets', 'readme', 'assets', 'relations', 'shell'] as const)(
    'opens the %s page the draft shows', async (section) => {
      readsRedirect(null);
      await expect(loadEditorPageBundle(draftId, section)).resolves.toMatchObject({ section });
    },
  );

  it('sends a page the draft does not show to the section Editor names', async () => {
    readsRedirect('basic');
    await expect(loadEditorPageBundle(draftId, 'readme'))
      .rejects.toMatchObject({ digest: `NEXT_REDIRECT;replace;${basicPath};307;` });
    await expect(loadEditorPageBundle(draftId, 'shell')).resolves.toMatchObject({ section: 'shell' });
  });

  it('keeps single-valued link parameters on the redirect', async () => {
    readsRedirect('basic');
    const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a02';
    await expect(loadEditorPageBundle(draftId, 'entries', entryId, {
      entry: entryId, focus: '/content/worldbook/content', line: '2', column: '1', tag: ['a', 'b'],
    })).rejects.toMatchObject({
      digest: `NEXT_REDIRECT;replace;${basicPath}?entry=${entryId}&focus=%2Fcontent%2Fworldbook%2Fcontent&line=2&column=1;307;`,
    });
  });
});
