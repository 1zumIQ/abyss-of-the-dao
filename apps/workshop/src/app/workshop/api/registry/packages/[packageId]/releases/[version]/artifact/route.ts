import { createWorkshopRegistryHeadHandler } from '../../../../../_lib/head';
import {
  workshopMaterializedRegistryArtifactHttpHandler,
} from '../../../../../_lib/materialized-artifact-runtime-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopRegistryArtifactRouteContext = Readonly<{
  params: Promise<Readonly<{ packageId: string; version: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopRegistryArtifactRouteContext,
): Promise<Response> {
  return workshopMaterializedRegistryArtifactHttpHandler(request, context.params);
}

export const HEAD = createWorkshopRegistryHeadHandler(GET);
