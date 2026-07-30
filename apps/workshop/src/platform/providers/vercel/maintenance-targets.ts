import 'server-only';

import type {
  WorkshopMaintenanceExecutionEnvironment,
  WorkshopMaintenanceTargetExecution,
} from '@/platform/maintenance';

export async function runWorkshopMaintenanceTargets<Execution>(
  executionEnvironment: WorkshopMaintenanceExecutionEnvironment,
  runLocal: () => Promise<Execution>,
  relayPreview: () => Promise<Execution>,
): Promise<WorkshopMaintenanceTargetExecution<Execution>> {
  if (executionEnvironment !== 'production') {
    return Object.freeze({
      local: await runLocal(),
      relayedPreview: null,
    });
  }
  const [localResult, relayResult] = await Promise.allSettled([
    Promise.resolve().then(runLocal),
    Promise.resolve().then(relayPreview),
  ]);
  if (localResult.status === 'rejected' || relayResult.status === 'rejected') {
    throw new Error('Workshop maintenance targets did not complete');
  }
  return Object.freeze({
    local: localResult.value,
    relayedPreview: relayResult.value,
  });
}
