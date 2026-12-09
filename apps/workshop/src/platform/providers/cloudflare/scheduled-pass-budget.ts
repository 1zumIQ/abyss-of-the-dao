import 'server-only';

import * as Data from 'effect/Data';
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
export async function untilPassBudgetEnds<Result>(
  budget: AbortSignal,
  read: () => Promise<Result>,
): Promise<Result> {
  budget.throwIfAborted();
  let stopWaiting = () => {};
  const ended = new Promise<never>((_resolve, reject) => {
    // A timeout or abort() without a reason ends the budget with a DOMException.
    stopWaiting = () => reject(budget.reason as DOMException);
  });
  budget.addEventListener('abort', stopWaiting, { once: true });
  try {
    return await Promise.race([read(), ended]);
  } finally {
    budget.removeEventListener('abort', stopWaiting);
  }
}
