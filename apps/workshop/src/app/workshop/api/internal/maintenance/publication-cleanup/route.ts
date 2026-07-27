import {
  workshopPublicationCleanupMaintenanceHttpHandlers,
} from './_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Next.js requires route segment config exports to remain statically analyzable literals.
export const maxDuration = 300;

export const GET = workshopPublicationCleanupMaintenanceHttpHandlers.runMaintenance;
