import {
  workshopAuthoringSectionReadHandlers,
} from '../../../../../authoring/_lib/section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntrySourceRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; entryId: string }>>;
}>;

export function GET(request: Request, context: DraftEntrySourceRouteContext): Promise<Response> {
  return workshopAuthoringSectionReadHandlers.getEntrySource(request, context.params);
}
