import { workshopDraftSectionCommands } from '../../../../../authoring/_lib/section-commands';
import { runWorkshopDraftSectionCommand } from '../../../../../authoring/_lib/section-mutation-executor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntryConversionRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; entryId: string }>>;
}>;

export function POST(request: Request, context: DraftEntryConversionRouteContext): Promise<Response> {
  return runWorkshopDraftSectionCommand(
    request, context.params, 'POST', workshopDraftSectionCommands.convertEntry,
  );
}
