import { describe, expect, it, vi } from 'vitest';

import { AuthoringDraftSliceIntegrityError } from '@daoyuan/editor/drafts/draft-slice-storage';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';

import { loadAuthoringDraftProjection, type LoadedAuthoringDraftContext } from './draft-read-context';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';

const projection = vi.hoisted(() => (
  vi.fn<typeof import('@daoyuan/editor/drafts/draft-read-projection').readAuthoringDraftProjections>()
));
vi.mock('@daoyuan/editor/drafts/draft-read-projection', () => ({
  readAuthoringDraftProjections: projection,
}));

const transaction = {} as WorkshopDatabaseTransaction;
const context = { row: { draftId: 'draft-id', revision: 1 } } as LoadedAuthoringDraftContext;

describe('Workshop draft read projection diagnostics', () => {
  it('preserves the original query error with the projection phase', async () => {
    const error = Object.assign(new Error('private failed query'), { code: '57014' });
    projection.mockReturnValueOnce(Effect.fail(error));

    await expect(runPromise(loadAuthoringDraftProjection(transaction, context, { fixed: ['basic'] })))
      .rejects.toBe(error);
    expect(readWorkshopFailurePhase(error)).toMatchObject({ phase: 'draft_projection' });
  });

  it('keeps explicit slice corruption as an integrity failure with its original cause', async () => {
    const error = new AuthoringDraftSliceIntegrityError('SLICE_CONTENT_HASH_MISMATCH');
    projection.mockReturnValueOnce(Effect.fail(error));

    await expect(runPromise(loadAuthoringDraftProjection(transaction, context, {}))).rejects.toMatchObject({
      code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED', cause: error,
    });
  });

  it.each([new Map(), new Map([['draft-id', { draftId: 'draft-id', revision: 2 }]])])(
    'keeps absent or mismatched projections fail-closed %#', async (result) => {
      projection.mockReturnValueOnce(Effect.succeed(result));

      await expect(runPromise(loadAuthoringDraftProjection(transaction, context, {}))).rejects.toMatchObject({
        code: 'AUTHORING_READ_MODEL_INTEGRITY_FAILED',
      });
    },
  );
});
