import { resetWorkshopDraft } from '../../../authoring/_lib/reset-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request, context: Readonly<{ params: Promise<Readonly<{ draftId: string }>> }>): Promise<Response> {
  return resetWorkshopDraft(request, context.params);
}
