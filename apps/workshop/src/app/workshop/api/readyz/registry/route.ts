import { probeWorkshopRegistryReadiness } from '@/platform/monitoring/registry-readiness';
import { createWorkshopReadinessRoute } from '@/platform/monitoring/readiness-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createWorkshopReadinessRoute({
  component: 'workshop-registry',
  operation: 'probe_registry',
  probe: probeWorkshopRegistryReadiness,
});
