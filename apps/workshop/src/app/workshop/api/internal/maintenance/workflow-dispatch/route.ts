import { workshopWorkflowDispatchMaintenanceHttpHandlers } from './_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export const GET = workshopWorkflowDispatchMaintenanceHttpHandlers.runMaintenance;
