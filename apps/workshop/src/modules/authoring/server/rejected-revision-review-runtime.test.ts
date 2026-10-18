import { describe, expect, it, vi } from 'vitest';
import type {
  WorkshopReadOnlyRequestIdentity,
} from '@/modules/identity/server/request-actor';

const mocks = vi.hoisted(() => {
  const createDraftFromRejectedSubmission = vi.fn();
  const runtime = { kind: 'review-runtime' };
  return {
    createDraftFromRejectedSubmission,
    createWorkshopReviewRuntime: vi.fn(() => runtime),
    runtime,
  };
});

vi.mock('@/modules/review/server/runtime', () => ({
  createWorkshopReviewRuntime: mocks.createWorkshopReviewRuntime,
}));

vi.mock('./rejected-revision', () => ({
  createDraftFromRejectedSubmission: mocks.createDraftFromRejectedSubmission,
}));

import { getWorkshopReviewRequestService } from './rejected-revision-review-runtime';

const requestIdentity = {
  readActor: vi.fn(),
  withReadOnlyActor: vi.fn(),
  withExistingActor: vi.fn(),
  withMutationActor: vi.fn(),
} satisfies WorkshopReadOnlyRequestIdentity<never>;

describe('rejected revision review runtime composition', () => {
  it('injects the authoring capability into one lazy review runtime', () => {
    const first = getWorkshopReviewRequestService(requestIdentity);
    const second = getWorkshopReviewRequestService(requestIdentity);

    expect(first).toBe(mocks.runtime);
    expect(second).toBe(first);
    expect(mocks.createWorkshopReviewRuntime).toHaveBeenCalledOnce();
    expect(mocks.createWorkshopReviewRuntime).toHaveBeenCalledWith(
      mocks.createDraftFromRejectedSubmission,
      requestIdentity,
    );
  });
});
