import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { createDrizzleScriptReviewAttemptPersistence } from '@daoyuan/script-review/server/drizzle-persistence';
import { createScriptReviewAnalysis } from '@daoyuan/script-review/workflow/analysis';
import { createUnconfiguredScriptReviewStages } from '@daoyuan/script-review/workflow/stages';
import { createWorkshopBlobPlatform } from '#workshop/provider/blob';
import { createWorkshopRuntimeDatabaseExecutor } from '@/platform/database';

/**
 * Configured Script Review analysis for one Workflow run. No stage runtime is
 * configured yet, so every attempt settles failed with its incomplete checks.
 */
export function createWorkshopScriptReviewAnalysis() {
  // A Workflow step must release its Neon WebSocket before its callback
  // settles, so each transaction opens its own operation-scoped session.
  const runDatabaseOperation = createWorkshopRuntimeDatabaseExecutor();
  return createScriptReviewAnalysis<WorkshopDatabaseTransaction>({
    configuration: { tools: [], models: [], references: [] },
    persistence: createDrizzleScriptReviewAttemptPersistence(),
    runTransaction: (operation) => runDatabaseOperation(
      (workshopDatabase) => workshopDatabase.transaction(operation),
    ),
    reportStore: createWorkshopBlobPlatform().privateStore,
    stages: createUnconfiguredScriptReviewStages(),
  });
}
