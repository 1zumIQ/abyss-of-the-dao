import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';

import {
  isWorkshopMonitoringEnabled,
} from '@/modules/monitoring/server/enablement';
import {
  probeWorkshopRegistryReadiness,
} from '@/modules/monitoring/server/registry-readiness';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createProductionReadinessHandler({
  component: 'workshop-registry',
  zone: 'workshop',
  isEnabled: isWorkshopMonitoringEnabled,
  probe: probeWorkshopRegistryReadiness,
});
