import { createWorkshopHeadHandler } from '@/app/workshop/api/_lib/head';
import { workshopDymodKeyRegistryHttpHandlers } from './_lib/handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = workshopDymodKeyRegistryHttpHandlers.get;
export const HEAD = createWorkshopHeadHandler(GET);
export const OPTIONS = workshopDymodKeyRegistryHttpHandlers.options;
