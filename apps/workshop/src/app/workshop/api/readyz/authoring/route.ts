import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';

import {
  isWorkshopMonitoringEnabled,
  probeWorkshopAuthoringReadiness,
} from '@/modules/monitoring/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createProductionReadinessHandler({
  component: 'workshop-authoring',
  zone: 'workshop',
  isEnabled: isWorkshopMonitoringEnabled,
  probe: probeWorkshopAuthoringReadiness,
});
