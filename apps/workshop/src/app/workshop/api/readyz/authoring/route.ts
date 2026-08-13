import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';

import {
  WORKSHOP_CDN_PROVIDER,
} from '#workshop/provider/cache-headers';
import {
  isWorkshopMonitoringEnabled,
} from '@/modules/monitoring/server/enablement';
import {
  probeWorkshopAuthoringReadiness,
} from '@/modules/monitoring/server/readiness';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createProductionReadinessHandler({
  component: 'workshop-authoring',
  zone: 'workshop',
  cdn: WORKSHOP_CDN_PROVIDER,
  isEnabled: isWorkshopMonitoringEnabled,
  probe: probeWorkshopAuthoringReadiness,
  onProbeFailure: (error, request) => reportWorkshopFailure(error, {
    boundary: 'readiness',
    subsystem: 'monitoring',
    operation: 'probe_authoring',
    httpStatus: 503,
  }, request),
});
