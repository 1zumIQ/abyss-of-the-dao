import { describe, expect, it } from 'vitest';

import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import { runWithinPassBudget } from './scheduled-pass-budget';

describe('scheduled pass budget', () => {
  it('aborts the pass signal with the named budget failure and still awaits the pass', async () => {
    const test = makeTestRunner();
    try {
      let budget: AbortSignal | undefined;
      let finishStep!: () => void;
      let finished = false;
      const pass = runWithinPassBudget(async (signal) => {
        budget = signal;
        // A started step finishes after the budget ends.
        await new Promise<void>((resolve) => { finishStep = resolve; });
        finished = true;
      }, { budgetMs: 300_000, runner: test.runner });

      expect(await test.nextWakeUp()).toBe(300_000);
      await test.advance(300_000);

      expect(budget?.reason).toMatchObject({
        _tag: 'ScheduledPassBudgetExpired',
        reason: 'pass_budget_expired',
        budgetMs: 300_000,
      });
      expect(finished).toBe(false);
      finishStep();
      await pass;
      expect(finished).toBe(true);
    } finally {
      await test.dispose();
    }
  });

  it('releases the budget when the pass ends first', async () => {
    const test = makeTestRunner();
    try {
      let budget: AbortSignal | undefined;
      await runWithinPassBudget(async (signal) => { budget = signal; }, { budgetMs: 300_000, runner: test.runner });

      await test.advance(300_000);

      expect(budget?.aborted).toBe(false);
    } finally {
      await test.dispose();
    }
  });

  it('rejects with the pass failure as raised', async () => {
    const test = makeTestRunner();
    try {
      const failure = new Error('maintenance failed');

      await expect(runWithinPassBudget(async () => { throw failure; }, { budgetMs: 300_000, runner: test.runner }))
        .rejects.toBe(failure);
    } finally {
      await test.dispose();
    }
  });
});
