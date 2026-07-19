import {
  workshopPublicationCleanupMaintenanceHttpHandlers,
} from './_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export const GET = workshopPublicationCleanupMaintenanceHttpHandlers.runMaintenance;
