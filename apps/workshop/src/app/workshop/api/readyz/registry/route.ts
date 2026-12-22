import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';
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
  isEnabled: isWorkshopZoneEnabled,
  probe: probeWorkshopRegistryReadiness,
  onProbeFailure: (error, request) => reportWorkshopFailure(error, {
    boundary: 'readiness',
    subsystem: 'monitoring',
    operation: 'probe_registry',
    httpStatus: 503,
  }, request),
});
