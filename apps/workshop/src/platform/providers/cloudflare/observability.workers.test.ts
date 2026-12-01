import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { mapAuthoringFailure } from '@daoyuan/assets/server/drizzle-persistence-primitives';
import { unwrapImagePersistenceResult } from '@daoyuan/assets/server/operation-primitives';
import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import { WorkshopAuthoringDraftDiffError } from '@daoyuan/editor/authoring/server/draft-diff';
import { WorkshopDraftResolutionPreviewError } from '@daoyuan/editor/authoring/server/draft-resolution-preview';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopValidationError } from '@daoyuan/validation/domain';
import { WorkshopRegistryError } from '@daoyuan/registry/domain/errors';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import { traceOperation } from '@daoyuan/monitoring/tracing';
import { createWorkshopAuthoringDiffHttpHandlers } from '@/app/workshop/api/authoring/_lib/diff-handlers';
import { createWorkshopAuthoringResolutionPreviewHttpHandlers } from '@/app/workshop/api/authoring/_lib/resolution-preview-handlers';
import { registerWorkshopObservability } from './observability-server';

type RecordedException = Readonly<{ name?: string; message?: string; stack?: string }>;
type TraceRecord = {
  name: string;
  ended: boolean;
  status?: { code: 'error' };
  exception?: RecordedException;
  attributes?: Readonly<Record<string, string | number | boolean>>;
};
const traceState = vi.hoisted(() => ({ spans: [] as TraceRecord[] }));

vi.mock('cloudflare:workers', () => ({
  env: { DAOYUAN_ENVIRONMENT: 'preview' },
  tracing: {
    enterSpan(name: string, callback: (span: {
      setStatus(status: { code: 'error' }): void;
      recordException(exception: RecordedException): void;
      setAttributes(attributes: TraceRecord['attributes']): void;
    }) => Promise<unknown>): Promise<unknown> {
      const span: TraceRecord = { name, ended: false };
      traceState.spans.push(span);
      return callback({
        setStatus(status) { span.status = status; },
        recordException(exception) { span.exception = exception; },
        setAttributes(attributes) { span.attributes = attributes; },
      })
        .finally(() => { span.ended = true; });
    },
  },
}));

beforeAll(() => registerWorkshopObservability());
beforeEach(() => { traceState.spans = []; });
afterEach(() => vi.restoreAllMocks());

describe('Cloudflare operation spans', () => {
  it.each([false, true])('waits for asynchronous work without logging or classifying it (failure: %s)', async (fail) => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warningLog = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let finish!: () => void;
    const work = new Promise<void>(resolve => { finish = resolve; });
    const error = new Error('owned by the caller: https://r2.example/build.json?X-Amz-Signature=signed-secret');
    const result = traceOperation('publication.build_artifact', async () => {
      await work;
      if (fail) throw error;
      return 42;
    });

    expect(traceState.spans).toEqual([{ name: 'publication.build_artifact', ended: false }]);
    finish();
    if (fail) {
      await expect(result).rejects.toBe(error);
      expect(readWorkshopFailurePhase(error)).not.toHaveProperty('phase');
    } else await expect(result).resolves.toBe(42);
    expect(traceState.spans).toEqual([{
      name: 'publication.build_artifact', ended: true,
      ...(fail ? {
        status: { code: 'error' },
        exception: {
          name: 'Error',
          message: 'owned by the caller: https://r2.example/build.json?[Redacted]',
          stack: expect.stringContaining('https://r2.example/build.json?[Redacted]'),
        },
      } : {}),
    }]);
    expect(JSON.stringify(traceState.spans)).not.toContain('signed-secret');
    expect(errorLog).not.toHaveBeenCalled();
    expect(warningLog).not.toHaveBeenCalled();
  });

  it.each([
    new WorkshopIdentityError('FORBIDDEN', 'Capability required'),
    new WorkshopAuthoringError('DRAFT_REVISION_CONFLICT', 'Stale draft revision'),
    new WorkshopValidationError('VALIDATION_RUN_STALE', 'Stale validation run'),
    new WorkshopRegistryError('PACKAGE_NOT_FOUND', 'Missing package'),
  ])('rethrows $code without failing enclosing operation spans', async (error) => {
    const result = traceOperation('profile_mutation', () => runFailurePhase(
      'draft_persistence', () => { throw error; },
    ));
    await expect(result).rejects.toBe(error);
    expect(traceState.spans).toEqual([
      { name: 'profile_mutation', ended: true },
      { name: 'draft_persistence', ended: true },
    ]);
    expect(readWorkshopFailurePhase(error).phase).toBe('draft_persistence');
  });

  it.each([
    new WorkshopIdentityError('TARGET_PROFILE_NOT_FOUND', 'Unexpected identity failure in authoring'),
    new WorkshopIdentityError('PROFILE_USAGE_MISSING', 'Profile usage is missing'),
    new WorkshopAuthoringError('DRAFT_DATA_INVALID', 'Invalid stored draft'),
    new WorkshopValidationError('CATALOG_SNAPSHOT_FAILED', 'Catalog unavailable'),
    new WorkshopRegistryError('REGISTRY_UNAVAILABLE', 'Registry unavailable'),
    new Error('Rollback failed', { cause: new WorkshopIdentityError('FORBIDDEN', 'Capability required') }),
  ])('records the original storage or integrity failure: $message', async (error) => {
    await expect(runFailurePhase('profile_callback', () => { throw error; })).rejects.toBe(error);
    expect(traceState.spans).toMatchObject([{
      status: { code: 'error' }, exception: { name: error.name, message: error.message },
    }]);
  });

  it.each([
    ['diff', new WorkshopAuthoringDraftDiffError('DRAFT_DIFF_CURRENT_INVALID'), 'DRAFT_DIFF_UNAVAILABLE', 422],
    ['resolution-preview', new WorkshopDraftResolutionPreviewError(), 'DRAFT_RESOLUTION_PREVIEW_UNAVAILABLE', 422],
    ['diff', new WorkshopAuthoringDraftDiffError('DRAFT_DIFF_BASELINE_INVALID'), 'SERVICE_UNAVAILABLE', 503],
  ] as const)('reports %s rejection %s through HTTP and tracing', async (view, error, code, status) => {
    const log = vi.spyOn(console, status === 422 ? 'warn' : 'error').mockImplementation(() => undefined);
    const dependencies = {
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
      requestIdentity: {
        readActor: async () => null,
        withReadOnlyActor: () => runFailurePhase('profile_callback', () => { throw error; }),
      },
    };
    const read = view === 'diff'
      ? createWorkshopAuthoringDiffHttpHandlers(dependencies).getDraftDiff
      : createWorkshopAuthoringResolutionPreviewHttpHandlers(dependencies).getResolutionPreview;
    const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
    const response = await read(
      new Request(`https://workshop.example/workshop/api/drafts/${draftId}/${view}`),
      Promise.resolve({ draftId }),
    );

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({ data: { code } });
    const failureId = response.headers.get('X-Workshop-Failure-Id');
    expect(failureId).toEqual(expect.any(String));
    expect(JSON.parse(log.mock.calls[0]![0])).toMatchObject({ failureId, httpCode: code });
    expect(traceState.spans).toEqual([{
      name: 'profile_callback', ended: true,
      ...(status === 503 ? {
        status: { code: 'error' }, exception: expect.objectContaining({ name: error.name, message: error.message }),
      } : {}),
    }]);
  });

  it('keeps the image 409 for both a non-editable draft and hidden corrupt data, tracing the corruption', async () => {
    for (const code of ['DRAFT_NOT_EDITABLE', 'DRAFT_DATA_INVALID']) {
      const result = runFailurePhase('profile_mutation', () => unwrapImagePersistenceResult(mapAuthoringFailure(code)));
      await expect(result).rejects.toMatchObject({ code: 'DRAFT_NOT_EDITABLE' });
    }
    expect(traceState.spans).toEqual([
      { name: 'profile_mutation', ended: true },
      {
        name: 'profile_mutation', ended: true, status: { code: 'error' },
        exception: expect.objectContaining({ name: 'WorkshopImageError' }),
      },
    ]);
  });

  it('keeps framework navigation out of failed spans and records attempt attributes', async () => {
    const notFound = Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;404'), {
      digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
    });
    await expect(runFailurePhase('draft_read', async () => { throw notFound; })).rejects.toBe(notFound);
    await traceOperation('workshop.cleanup.asset_gc', async () => undefined, { 'daoyuan.attempt': 3 });

    expect(traceState.spans).toEqual([
      { name: 'draft_read', ended: true },
      { name: 'workshop.cleanup.asset_gc', ended: true, attributes: { 'daoyuan.attempt': 3 } },
    ]);
    expect(readWorkshopFailurePhase(notFound)).not.toHaveProperty('phase');
  });
});
