import { readWikiPackagePublication } from '#workshop/provider/wiki-publication';

import { createWorkshopRegistryHeadHandler } from '../../../_lib/head';
import { createWikiPackagePublicationHttpHandler } from './_lib/handler';

export const runtime = 'nodejs';
export const dynamic = 'auto';

type WikiPackagePublicationRouteContext = Readonly<{
  params: Promise<Readonly<{ packageId: string }>>;
}>;

const getWikiPackagePublication = createWikiPackagePublicationHttpHandler({
  environment: process.env,
  readPublished: readWikiPackagePublication,
});

export function GET(
  request: Request,
  context: WikiPackagePublicationRouteContext,
): Promise<Response> {
  return getWikiPackagePublication(request, context.params);
}

export const HEAD = createWorkshopRegistryHeadHandler(GET);
