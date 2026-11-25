import { readWikiContentEquivalentVersions } from '@daoyuan/wiki-authoring/server/publication-source';

import { readWikiPackagePublication } from '#workshop/provider/wiki-publication';
import { withWorkshopDb } from '@/platform/database';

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
  readContentVersions: (sources) => (
    sources.length === 0 ? Promise.resolve(new Map()) : withWorkshopDb((database) => (
      readWikiContentEquivalentVersions(database, sources)
    ))
  ),
});

export function GET(
  request: Request,
  context: WikiPackagePublicationRouteContext,
): Promise<Response> {
  return getWikiPackagePublication(request, context.params);
}

export const HEAD = createWorkshopRegistryHeadHandler(GET);
