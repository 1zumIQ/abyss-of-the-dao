import { workshopDraftSectionReads } from '@daoyuan/editor/authoring/server/section-reads';

import { workshopDraftSectionCommands } from '../../../../authoring/_lib/section-commands';
import { runWorkshopDraftSectionCommand } from '../../../../authoring/_lib/section-mutation-executor';
import { readWorkshopDraftSection } from '../../../../authoring/_lib/section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntryRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; entryId: string }>>;
}>;

export function GET(request: Request, context: DraftEntryRouteContext): Promise<Response> {
  return readWorkshopDraftSection(request, context.params, workshopDraftSectionReads.entry);
}

export function PUT(request: Request, context: DraftEntryRouteContext): Promise<Response> {
  return runWorkshopDraftSectionCommand(
    request, context.params, 'PUT', workshopDraftSectionCommands.updateEntry,
  );
}

export function DELETE(request: Request, context: DraftEntryRouteContext): Promise<Response> {
  return runWorkshopDraftSectionCommand(
    request, context.params, 'DELETE', workshopDraftSectionCommands.deleteEntry,
  );
}
