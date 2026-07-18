import { workshopAssetHttpHandlers } from '../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PrivateImageRouteContext = Readonly<{
  params: Promise<Readonly<{ privateObjectId: string }>>;
}>;

export function GET(request: Request, context: PrivateImageRouteContext): Promise<Response> {
  return workshopAssetHttpHandlers.getPrivatePreview(request, context.params);
}
