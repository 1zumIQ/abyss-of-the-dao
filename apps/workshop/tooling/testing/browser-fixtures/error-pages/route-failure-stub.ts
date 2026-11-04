import { useMemo } from 'react';

import type { useWorkshopRouteFailureReporting as useReporting } from '@daoyuan/workshop-observability/route-failure-reporting';
import { formatWorkshopFailureDetails } from '@daoyuan/workshop-observability/support';

export const fixtureFailureId = 'f17e2026-1020-4000-8000-000000000001';

/**
 * Stands in for the route error reporting: diagnostics use a sample ID and the
 * opt-in upload resolves offline; `?upload=failed|recorded` previews the other outcomes.
 */
export const useWorkshopRouteFailureReporting: typeof useReporting = (_subsystem, operation) => useMemo(() => ({
  initialDiagnostics: formatWorkshopFailureDetails({ operation }),
  report: async () => formatWorkshopFailureDetails({ failureId: fixtureFailureId, operation }),
  upload: async () => {
    const outcome = new URLSearchParams(window.location.search).get('upload');
    await new Promise((resolve) => setTimeout(resolve, 900));
    return outcome === 'failed' || outcome === 'recorded' ? outcome : 'sent';
  },
}), [operation]);
