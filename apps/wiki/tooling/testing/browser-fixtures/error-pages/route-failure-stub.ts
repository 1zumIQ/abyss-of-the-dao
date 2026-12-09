import { useMemo } from 'react';

import { formatWikiFailureReport } from '@daoyuan/wiki-observability/client';
import type { useWikiRouteFailureReporting as useReporting } from '@daoyuan/wiki-observability/client/route-failure';

const fixtureFailureId = 'f17e2026-1020-4000-8000-000000000002';

/**
 * Stands in for the route error reporting: diagnostics use a sample ID and the
 * opt-in upload resolves offline; `?upload=failed` previews the other outcome.
 */
export const useWikiRouteFailureReporting: typeof useReporting = (operation) => useMemo(() => ({
  report: async (error) => formatWikiFailureReport({ reference: fixtureFailureId, operation, time: Date.now(), error }),
  upload: async () => {
    const outcome = new URLSearchParams(window.location.search).get('upload');
    await new Promise((resolve) => setTimeout(resolve, 900));
    return outcome === 'failed' ? outcome : 'sent';
  },
}), [operation]);
