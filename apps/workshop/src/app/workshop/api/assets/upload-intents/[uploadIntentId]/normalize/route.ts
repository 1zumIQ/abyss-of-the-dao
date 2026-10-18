import {
  workshopAssetNormalizeUploadHandler,
} from '../../../_lib/normalization-runtime-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type NormalizeRouteContext = Readonly<{
  params: Promise<Readonly<{ uploadIntentId: string }>>;
}>;

export function POST(request: Request, context: NormalizeRouteContext): Promise<Response> {
  return workshopAssetNormalizeUploadHandler(request, context.params);
}
