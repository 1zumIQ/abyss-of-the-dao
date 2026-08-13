import { workshopAssetHttpHandlers } from '../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type CancelRouteContext = Readonly<{
  params: Promise<Readonly<{ uploadIntentId: string }>>;
}>;

export function POST(request: Request, context: CancelRouteContext): Promise<Response> {
  return workshopAssetHttpHandlers.cancelUpload(request, context.params);
}
