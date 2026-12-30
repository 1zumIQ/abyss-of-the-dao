import { createWorkshopHeadHandler } from '@/app/workshop/api/_lib/head';
import { workshopRegistryHttpHandlers } from '../../../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'auto';

type Context = Readonly<{ params: Promise<{ packageId: string; version: string }> }>;

export function GET(request: Request, { params }: Context): Promise<Response> {
  return workshopRegistryHttpHandlers.getReleaseBrowse(request, params);
}

export const HEAD = createWorkshopHeadHandler(GET);
