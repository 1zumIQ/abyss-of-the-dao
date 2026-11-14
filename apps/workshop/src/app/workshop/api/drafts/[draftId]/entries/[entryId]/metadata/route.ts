import { workshopDraftSectionCommands } from '../../../../../authoring/_lib/section-commands';
import { runWorkshopDraftSectionCommand } from '../../../../../authoring/_lib/section-mutation-executor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntryMetadataRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; entryId: string }>>;
}>;

export function PATCH(request: Request, context: DraftEntryMetadataRouteContext): Promise<Response> {
  return runWorkshopDraftSectionCommand(
    request, context.params, 'PATCH', workshopDraftSectionCommands.updateEntryMetadata,
  );
}
