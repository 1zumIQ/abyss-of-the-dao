import { workshopAssetMaintenanceHttpHandlers } from './_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = workshopAssetMaintenanceHttpHandlers.runMaintenance;
