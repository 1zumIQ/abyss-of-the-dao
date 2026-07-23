import {
  workshopDownloadRankingRuntimeHandlers,
} from '../../../_lib/download-ranking-runtime-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PackageDownloadCountRouteContext = Readonly<{
  params: Promise<Readonly<{ packageId: string }>>;
}>;

export function GET(
  request: Request,
  context: PackageDownloadCountRouteContext,
): Promise<Response> {
  return workshopDownloadRankingRuntimeHandlers.packageCount(request, context.params);
}

export function HEAD(
  request: Request,
  context: PackageDownloadCountRouteContext,
): Promise<Response> {
  return workshopDownloadRankingRuntimeHandlers.packageCount(request, context.params);
}
