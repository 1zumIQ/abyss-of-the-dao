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

import { respondAuthoringRead } from '@/app/workshop/api/authoring/_lib/read-http';
import { createWorkshopDatabaseExecutor } from '@daoyuan/database/workshop/server';
import { workshopFailureFingerprint } from '@daoyuan/workshop-observability/failure';

import { loadEditorPageBundle } from './authoring-editor-page';

const operations = vi.hoisted(() => ({
  read: vi.fn<typeof import('@daoyuan/editor/authoring/server/editor-query').readAuthoringEditorPages>(),
  identity: vi.fn<typeof import('@/app/workshop/_lib/private-page-request').workshopPageRequestIdentity.withReadOnlyActor>(),
}));

vi.mock('@daoyuan/editor/authoring/server/editor-query', () => ({
  readAuthoringEditorPages: operations.read,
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

    await expect(loadEditorPageBundle({ draftId: 'draft-id', locale: 'en' }, 'basic')).rejects.toBe(error);
    expect(reports).toMatchObject([{
      boundary: 'next-request', subsystem: 'authoring', operation: 'read_draft_editor_basic',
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
    const shell = { section: 'shell' } as NonNullable<Awaited<ReturnType<typeof operations.read>>>[number];
    operations.read.mockImplementation(async (_transaction, _actor, _draftId, _request, options) => {
      options.reportValidationUnavailable?.(error);
      return [shell];
    });

    await expect(loadEditorPageBundle({ draftId: 'draft-id', locale: 'en' }, 'shell')).resolves.toBe(shell);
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

    await expect(loadEditorPageBundle({ draftId: 'draft-id', locale: 'en' }, 'shell')).rejects.toBe(error);
    expect(reports[0]?.error).toMatchObject({
      phase: 'profile_prepare', classification: 'network_connection', code: 'ECONNRESET',
    });
  });

  it('groups a database outage on the page and on its API route as one failure of the database', async () => {
    const lostSocket = () => new TypeError('This socket has been closed.');
    const withDatabase = createWorkshopDatabaseExecutor(() => { throw lostSocket(); });
    operations.identity.mockImplementation(() => withDatabase(async () => null as never));

    await expect(loadEditorPageBundle({ draftId: 'draft-id', locale: 'en' }, 'shell')).rejects.toMatchObject({ cause: lostSocket() });
    const response = await respondAuthoringRead(
      'get_editor_shell',
      new Request('https://example.test/workshop/api/drafts/draft-id/editor'),
      () => withDatabase(async () => new Response()),
    );

    expect(response.status).toBe(503);
    const outage = {
      fault: { component: 'database', reason: 'connect-failed' },
      error: { classification: 'database_connection', phase: 'database_connect', retryable: true, durationMs: expect.any(Number) },
    };
    expect(reports).toMatchObject([
      { operation: 'read_draft_editor_shell', ...outage },
      { operation: 'get_editor_shell', httpStatus: 503, ...outage },
    ]);
    const [page, route] = reports.map((report) => workshopFailureFingerprint(report));
    expect(route).toEqual(page);
  });

  it.each([notFound, () => redirect('/workshop')])(
    'leaves framework navigation control flow unreported %#', async (navigate) => {
      operations.read.mockImplementation(async () => navigate());

      await expect(loadEditorPageBundle({ draftId: 'draft-id', locale: 'en' }, 'basic')).rejects.toBeDefined();
      expect(reports).toEqual([]);
    },
  );

  it('returns an inaccessible draft without reporting a failure', async () => {
    await expect(loadEditorPageBundle({ draftId: 'draft-id', locale: 'en' }, 'basic')).resolves.toBeNull();
    expect(reports).toEqual([]);
  });
});

describe('Workshop draft editor authoring-mode redirect', () => {
  const route = { draftId: '01890d57-02d8-7cc1-98a1-123456789a01', locale: 'zh' };
  const basicPath = `/workshop/zh/drafts/${route.draftId}/basic`;

  function readsRedirect(redirectSection: WorkshopDraftEditorSection | null) {
    operations.read.mockImplementation(async (_transaction, _actor, _draftId, pages) => pages.map(page => (
      page.section === 'shell' ? { section: page.section } : { section: page.section, redirectSection }
    ) as never));
  }

  it.each(['basic', 'entries', 'opening-presets', 'readme', 'assets', 'relations', 'shell'] as const)(
    'opens the %s page the draft shows', async (section) => {
      readsRedirect(null);
      await expect(loadEditorPageBundle(route, section)).resolves.toMatchObject({ section });
    },
  );

  it('sends a page the draft does not show to the section Editor names', async () => {
    readsRedirect('basic');
    await expect(loadEditorPageBundle(route, 'readme'))
      .rejects.toMatchObject({ digest: `NEXT_REDIRECT;replace;${basicPath};307;` });
    await expect(loadEditorPageBundle(route, 'shell')).resolves.toMatchObject({ section: 'shell' });
  });

  it('keeps single-valued link parameters on the redirect', async () => {
    readsRedirect('basic');
    const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a02';
    await expect(loadEditorPageBundle(route, 'entries', entryId, {
      entry: entryId, focus: '/content/worldbook/content', line: '2', column: '1', tag: ['a', 'b'],
    })).rejects.toMatchObject({
      digest: `NEXT_REDIRECT;replace;${basicPath}?entry=${entryId}&focus=%2Fcontent%2Fworldbook%2Fcontent&line=2&column=1;307;`,
    });
  });
});
