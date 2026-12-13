import 'server-only';

import * as Data from 'effect/Data';
import type { EffectRunner } from '@daoyuan/effect-kit/run';

import { runWorkshopScheduledMaintenance } from '@/app/workshop/api/internal/maintenance/_lib/scheduled-maintenance';
import { runWithinPassBudget } from '@/platform/providers/cloudflare/scheduled-pass-budget';
import { reconcileWorkshopWorkflows } from '@/platform/providers/cloudflare/workflow-reconciliation';
import { startScheduledWikiPublication } from '@/platform/providers/cloudflare/wiki-publication';
import { publishWorkshopRegistryMetadataQueueMessage } from '@/platform/registry/metadata-queue-publisher';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/**
 * A scheduled pass starts no step after this budget and stops waiting for a
 * Workflows status read at it; the next pass picks up the rest. A step already
 * started finishes. The database client bounds a started database operation,
 * so a pass ends before the next ten-minute pass and inside the 15-minute Cron
 * limit unless a started Workflows, Agent or Queue call itself hangs.
 */
const SCHEDULED_PASS_BUDGET_MS = 5 * 60 * 1_000;

/** The ten-minute Workflows reconciliation trigger, as the deployment configures it. */
export const RECONCILIATION_CRON = '*/10 * * * *';
/** The two-hour maintenance trigger, as the deployment configures it. */
export const MAINTENANCE_CRON = '10 */2 * * *';

/** A Cron trigger the deployment configures and this Worker has no pass for. */
class WorkshopScheduledTriggerUnknown extends Data.TaggedError('WorkshopScheduledTriggerUnknown')<{
  readonly reason: 'cron_not_configured';
  readonly cron: string;
}> {}

export type WorkshopScheduledPassOptions = Readonly<{
  /** Runs the pass budget; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>;

/**
 * The Worker's Cron handler: the ten-minute Workflows reconciliation or the
 * two-hour maintenance pass, each under one budget on the runner's clock.
 */
export function createWorkshopScheduledPass({ runner }: WorkshopScheduledPassOptions = {}) {
  return (controller: ScheduledController, workerEnv: CloudflareEnv): Promise<void> => {
    if (controller.cron !== RECONCILIATION_CRON && controller.cron !== MAINTENANCE_CRON) {
      return Promise.reject(new WorkshopScheduledTriggerUnknown({ reason: 'cron_not_configured', cron: controller.cron }));
    }
    return runWithinPassBudget((budget) => runPromise(Effect.gen(function* () {
      if (controller.cron === RECONCILIATION_CRON) {
        yield* portStep(() => reconcileWorkshopWorkflows(workerEnv, budget));
        return;
      }
      yield* portStep(() => runWorkshopScheduledMaintenance(
        controller.scheduledTime,
        workerEnv.DAOYUAN_ENVIRONMENT,
        {
          sendRegistryReconciliation: () => (
            publishWorkshopRegistryMetadataQueueMessage({
              kind: 'scheduled_reconciliation',
            })
          ),
        },
        budget,
      ));
      yield* portStep(() => startScheduledWikiPublication(workerEnv, budget));
    })), { budgetMs: SCHEDULED_PASS_BUDGET_MS, ...(runner === undefined ? {} : { runner }) });
  };
}
