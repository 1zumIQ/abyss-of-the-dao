import 'server-only';

import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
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
