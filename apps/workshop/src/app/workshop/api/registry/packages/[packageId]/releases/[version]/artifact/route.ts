import {
  workshopMaterializedRegistryArtifactHttpHandlers,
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
  return workshopMaterializedRegistryArtifactHttpHandlers.GET(request, context.params);
}

export function HEAD(
  request: Request,
  context: WorkshopRegistryArtifactRouteContext,
): Promise<Response> {
  return workshopMaterializedRegistryArtifactHttpHandlers.HEAD(request, context.params);
}
