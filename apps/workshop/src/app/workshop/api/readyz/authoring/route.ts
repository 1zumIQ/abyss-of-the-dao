import { createProductionReadinessHandler } from '@daoyuan/monitoring/server';

import {
  isWorkshopMonitoringEnabled,
} from '@/modules/monitoring/server/enablement';
import {
  probeWorkshopAuthoringReadiness,
} from '@/modules/monitoring/server/readiness';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createProductionReadinessHandler({
  component: 'workshop-authoring',
  zone: 'workshop',
  isEnabled: isWorkshopMonitoringEnabled,
  probe: probeWorkshopAuthoringReadiness,
});
