import { notFound, redirect } from 'next/navigation';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopAuthoringReadModelError } from '@/modules/authoring/server/read-model';
import type { WorkshopActor } from '@/modules/identity/domain/contracts';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';
import type { SanitizedWorkshopFailure } from '@/platform/observability';
import { reportWorkshopServerFailure } from '@/platform/observability/server';
import { recordWorkshopFailurePhase } from '@/platform/observability/server/failure-phase';
import { installWorkshopFailureReporter } from '@/platform/observability/server/reporter';

import { loadEditorPageBundle } from './authoring-editor-page';

const operations = vi.hoisted(() => ({
  read: vi.fn<typeof import('@/modules/authoring/server/editor-query').readAuthoringEditorPageBundle>(),
  identity: vi.fn<typeof import('@/modules/identity/server/read-only-request-identity').workshopReadOnlyRequestIdentity.withReadOnlyActor>(),
}));

vi.mock('@/modules/authoring/server/editor-query', () => ({
  readAuthoringEditorPageBundle: operations.read,
}));
vi.mock('@/modules/identity/server/read-only-request-identity', () => ({
  workshopReadOnlyRequestIdentity: { withReadOnlyActor: operations.identity },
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
    result: await callback(actor, transaction),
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

  it('preserves identity-read diagnostics before the editor query', async () => {
    const error = Object.assign(new Error('private identity connection'), { code: 'ECONNRESET' });
    recordWorkshopFailurePhase(error, 'profile_prepare', 3);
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
