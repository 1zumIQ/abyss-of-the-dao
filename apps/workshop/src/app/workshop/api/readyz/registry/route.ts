import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';

import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';
import {
  isWorkshopMonitoringEnabled,
} from '@/platform/monitoring/enablement';
import {
  probeWorkshopRegistryReadiness,
} from '@/platform/monitoring/registry-readiness';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createProductionReadinessHandler({
  environment: () => process.env,
  component: 'workshop-registry',
  zone: 'workshop',
  cdnHeaders: createWorkshopProviderCacheHeaders('no-store'),
  isEnabled: isWorkshopMonitoringEnabled,
  probe: probeWorkshopRegistryReadiness,
  onProbeFailure: (error, request) => reportWorkshopFailure(error, {
    boundary: 'readiness',
    subsystem: 'monitoring',
    operation: 'probe_registry',
    httpStatus: 503,
  }, request),
});
