import 'server-only';

import type {
  WorkshopMaintenanceExecutionEnvironment,
  WorkshopMaintenanceTargetExecution,
} from '@/platform/maintenance';

/**
 * Preview and Production are independent Workers environments with their own
 * Cron trigger; a Production invocation must never relay into Preview.
 */
export async function runWorkshopMaintenanceTargets<Execution>(
  _executionEnvironment: WorkshopMaintenanceExecutionEnvironment,
  runLocal: () => Promise<Execution>,
  _relayPreview: () => Promise<Execution>,
): Promise<WorkshopMaintenanceTargetExecution<Execution>> {
  return Object.freeze({
    local: await runLocal(),
    relayedPreview: null,
  });
}
