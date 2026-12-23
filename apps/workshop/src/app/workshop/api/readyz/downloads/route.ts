import { probeWorkshopDownloadsReadiness } from '@/platform/monitoring/readiness';
import { createWorkshopReadinessRoute } from '@/platform/monitoring/readiness-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createWorkshopReadinessRoute({
  component: 'workshop-downloads',
  operation: 'probe_downloads',
  probe: probeWorkshopDownloadsReadiness,
});
