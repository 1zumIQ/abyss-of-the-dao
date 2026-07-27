import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';

import {
  isWorkshopMonitoringEnabled,
  probeWorkshopRegistryReadiness,
} from '@/modules/monitoring/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createProductionReadinessHandler({
  component: 'workshop-registry',
  zone: 'workshop',
  isEnabled: isWorkshopMonitoringEnabled,
  probe: probeWorkshopRegistryReadiness,
});
