import 'server-only';

import * as Data from 'effect/Data';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import type { WorkshopWorkflowExecution } from './workflow-start';

type ScheduledPassFamily = WorkshopWorkflowExecution['kind'] | 'wiki_publication';

/** Wiki generation and publication share the publication observability subsystem. */
export function scheduledWorkflowSubsystem(family: ScheduledPassFamily) {
  return family === 'wiki_generation' || family === 'wiki_publication' ? 'publication' : family;
}

/** A scheduled pass reached its budget with work of one family left for the next pass. */
class ScheduledPassBudgetEnded extends Data.TaggedError('ScheduledPassBudgetEnded')<{
  readonly reason: 'pass_budget_ended';
  readonly family: ScheduledPassFamily;
  readonly pendingItems: number;
}> {}

/**
 * A scheduled pass's budget ran out: the reason its budget signal aborts with.
 * Work the pass had not started is left for the next pass; a step already
 * started finishes.
 */
class ScheduledPassBudgetExpired extends Data.TaggedError('ScheduledPassBudgetExpired')<{
  readonly reason: 'pass_budget_expired';
  readonly budgetMs: number;
}> {}

export type ScheduledPassBudgetOptions = Readonly<{
  budgetMs: number;
  runner?: EffectRunner;
}>;

/**
 * Runs one scheduled pass with its budget signal. The budget is a timer on
 * the runner's clock: when it passes, the signal aborts with
 * `ScheduledPassBudgetExpired`, so the pass starts no further step and stops
 * waiting where it waits through `untilPassBudgetEnds`. The pass is awaited to
 * its end, and the timer is released when it ends.
 */
export function runWithinPassBudget(
  pass: (budget: AbortSignal) => Promise<void>,
  { budgetMs, runner = liveRunner }: ScheduledPassBudgetOptions,
): Promise<void> {
  const bounded = Effect.gen(function* () {
    // The signal is for the pass's platform calls and checks; the budget fiber is this scope's.
    const budget = new AbortController();
    yield* Effect.forkScoped(Effect.sleep(Duration.millis(budgetMs)).pipe(
      Effect.andThen(Effect.sync(() => budget.abort(new ScheduledPassBudgetExpired({
        reason: 'pass_budget_expired',
        budgetMs,
      })))),
    ));
    yield* Effect.tryPromise({
      try: () => pass(budget.signal),
      // The pass's failures keep their identity for the entry's own reporting.
      catch: (cause) => cause,
    });
  }).pipe(Effect.scoped, Effect.withSpan('workshop.scheduled-pass'));
  return runPromise(bounded, { runner });
}

/** One warning per family the pass budget cut short, so repeated starvation is visible. */
export function reportPassBudgetEnded(family: ScheduledPassFamily, pendingItems: number): void {
  reportWorkshopFailure(new ScheduledPassBudgetEnded({ reason: 'pass_budget_ended', family, pendingItems }), {
    level: 'warning',
    boundary: 'scheduled',
    subsystem: scheduledWorkflowSubsystem(family),
    operation: 'reconcile_workflow_budget',
    retryable: true,
    errorProjection: {
      kind: 'ReconciliationBudgetEnded',
      classification: family,
      counters: { pendingItems },
    },
  });
}

/**
 * Waits for a Workflows status read only while the pass budget lasts. The
 * call has no client timeout, so once the budget ends the pass stops waiting
 * and the read rejects with the budget's reason; the next pass reads again.
 */
export function untilPassBudgetEnds<Result>(
  budget: AbortSignal,
  read: () => Promise<Result>,
): Promise<Result> {
  budget.throwIfAborted();
  return runPromise(Effect.tryPromise({
    try: () => read(),
    // The provider's rejection stays as raised.
    catch: (cause) => cause,
  }), { signal: budget });
}
