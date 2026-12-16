import { workshopDraftSectionCommands } from '../../../../authoring/_lib/section-commands';
import { runWorkshopDraftSectionCommand } from '../../../../authoring/_lib/section-mutation-executor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftReplacementRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; entryId: string }>>;
}>;

export function PUT(request: Request, context: DraftReplacementRouteContext): Promise<Response> {
  return runWorkshopDraftSectionCommand(
    request, context.params, 'PUT', workshopDraftSectionCommands.updateReplacement,
  );
}
