import type * as Fiber from 'effect/Fiber';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { settleBackgroundSave } from './background-save';
import { WorkshopAuthoringApiError } from '../failures';
import { DraftMutationCoordinator } from './draft-mutation-coordinator';

/** Resolves once the settling fiber has handled the save's outcome. */
const settled = (fiber: Fiber.Fiber<void, unknown>) => new Promise<void>((resolve) => {
  fiber.addObserver(() => { resolve(); });
});

function coordinatorWithFailingSave(failure: unknown) {
  const coordinator = new DraftMutationCoordinator({ draftId: 'draft-1', revision: 1 });
  coordinator.register('readme', { revision: 1, value: 'initial' }, {
    load: async () => ({ revision: 1, value: 'initial' }),
    save: async () => { throw failure; },
  });
  coordinator.update('readme', 'edited');
  return coordinator;
}

describe('settleBackgroundSave', () => {
  let reported: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    // The page's failure reporter; jsdom and Node have none.
    reported = vi.fn();
    vi.stubGlobal('reportError', reported);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stays quiet about a failed save the author edited again once it was shown', async () => {
    const coordinator = coordinatorWithFailingSave(
      new WorkshopAuthoringApiError(503, 'SERVICE_UNAVAILABLE', 'unavailable'),
    );
    // The author types again the moment the failure appears.
    coordinator.subscribeSection('readme', () => {
      if (coordinator.getSectionSnapshot('readme')?.state === 'error') coordinator.update('readme', 'edited again');
    });

    await settled(settleBackgroundSave(coordinator.flush('readme')));

    expect(coordinator.getSectionSnapshot('readme')?.state).toBe('dirty');
    expect(reported).not.toHaveBeenCalled();
  });

  it('leaves a bug in the save to the coordinator, which shows it and raises it once', async () => {
    const bug = new TypeError('undefined is not a function');
    const coordinator = coordinatorWithFailingSave(bug);

    await settled(settleBackgroundSave(coordinator.flush('readme')));

    expect(coordinator.getSectionSnapshot('readme')).toMatchObject({ state: 'error', message: { error: bug } });
    expect(reported).toHaveBeenCalledExactlyOnceWith(bug);
  });

  it('raises a rejection the coordinator did not answer', async () => {
    const coordinator = new DraftMutationCoordinator({ draftId: 'draft-1', revision: 1 });

    await settled(settleBackgroundSave(coordinator.flush('unregistered')));

    expect(reported).toHaveBeenCalledOnce();
  });
});
