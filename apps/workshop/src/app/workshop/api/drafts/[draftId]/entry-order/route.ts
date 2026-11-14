import { workshopDraftSectionCommands } from '../../../authoring/_lib/section-commands';
import { runWorkshopDraftSectionCommand } from '../../../authoring/_lib/section-mutation-executor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntryOrderRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function PUT(request: Request, context: DraftEntryOrderRouteContext): Promise<Response> {
  return runWorkshopDraftSectionCommand(
    request, context.params, 'PUT', workshopDraftSectionCommands.reorderEntries,
  );
}
