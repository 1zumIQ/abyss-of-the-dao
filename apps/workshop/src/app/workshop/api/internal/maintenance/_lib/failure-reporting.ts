import 'server-only';

import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

export type WorkshopMaintenanceTarget =
  | 'assets'
  | 'publication-cleanup'
  | 'registry'
  | 'workflow-dispatch';

export type WorkshopMaintenanceFailureReporter = (
  request: Request,
  error: unknown,
) => void;

export function createWorkshopMaintenanceFailureReporter(
  target: WorkshopMaintenanceTarget,
  report: typeof reportWorkshopFailure = reportWorkshopFailure,
): WorkshopMaintenanceFailureReporter {
  return (request, error) => {
    try {
      report(error, {
        boundary: 'maintenance',
        subsystem: target === 'registry'
          ? 'registry'
          : target === 'workflow-dispatch'
            ? 'monitoring'
            : 'publication',
        operation: `run_${target.replace('-', '_')}_maintenance`,
        httpStatus: 503,
        httpCode: 'SERVICE_UNAVAILABLE',
      }, request);
    } catch {
      // Maintenance responses must not depend on diagnostics.
    }
  };
}
