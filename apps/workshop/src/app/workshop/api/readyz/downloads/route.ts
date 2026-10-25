import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';

import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';
import {
  isWorkshopMonitoringEnabled,
} from '@/modules/monitoring/server/enablement';
import {
  probeWorkshopDownloadsReadiness,
} from '@/modules/monitoring/server/readiness';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createProductionReadinessHandler({
  component: 'workshop-downloads',
  zone: 'workshop',
  cdnHeaders: createWorkshopProviderCacheHeaders('no-store'),
  isEnabled: isWorkshopMonitoringEnabled,
  probe: probeWorkshopDownloadsReadiness,
  onProbeFailure: (error, request) => reportWorkshopFailure(error, {
    boundary: 'readiness',
    subsystem: 'monitoring',
    operation: 'probe_downloads',
    httpStatus: 503,
  }, request),
});
