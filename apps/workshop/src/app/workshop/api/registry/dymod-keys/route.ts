import { createWorkshopRegistryHeadHandler } from '../_lib/head';
import { workshopDymodKeyRegistryHttpHandlers } from './_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = workshopDymodKeyRegistryHttpHandlers.get;
export const HEAD = createWorkshopRegistryHeadHandler(GET);
export const OPTIONS = workshopDymodKeyRegistryHttpHandlers.options;
