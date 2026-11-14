import { workshopDraftSectionCommands } from '../../../../authoring/_lib/section-commands';
import { runWorkshopDraftSectionCommand } from '../../../../authoring/_lib/section-mutation-executor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntryRecursionRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function POST(request: Request, context: DraftEntryRecursionRouteContext): Promise<Response> {
  return runWorkshopDraftSectionCommand(
    request, context.params, 'POST', workshopDraftSectionCommands.disableEntryRecursion,
  );
}
