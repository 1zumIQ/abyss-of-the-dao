import { workshopRegistryHttpHandlers } from '../_lib/runtime-handlers';
import { createWorkshopHeadHandler } from '@/app/workshop/api/_lib/head';

export const runtime = 'nodejs';
export const dynamic = 'auto';

export function GET(request: Request): Promise<Response> {
  return workshopRegistryHttpHandlers.listPackages(request);
}

export const HEAD = createWorkshopHeadHandler(GET);
