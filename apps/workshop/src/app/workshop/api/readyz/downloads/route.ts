import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';
import {
  probeWorkshopDownloadsReadiness,
} from '@/platform/monitoring/readiness';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createProductionReadinessHandler({
  environment: () => process.env,
  component: 'workshop-downloads',
  zone: 'workshop',
  cdnHeaders: createWorkshopProviderCacheHeaders('no-store'),
  isEnabled: isWorkshopZoneEnabled,
  probe: probeWorkshopDownloadsReadiness,
  onProbeFailure: (error, request) => reportWorkshopFailure(error, {
    boundary: 'readiness',
    subsystem: 'monitoring',
    operation: 'probe_downloads',
    httpStatus: 503,
  }, request),
});
