import { workshopDraftSectionReads } from '@daoyuan/editor/authoring/server/section-reads';

import { workshopDraftSectionCommands } from '../../../authoring/_lib/section-commands';
import { runWorkshopDraftSectionCommand } from '../../../authoring/_lib/section-mutation-executor';
import { readWorkshopDraftSection } from '../../../authoring/_lib/section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntriesRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftEntriesRouteContext): Promise<Response> {
  return readWorkshopDraftSection(request, context.params, workshopDraftSectionReads.entries);
}

export function POST(request: Request, context: DraftEntriesRouteContext): Promise<Response> {
  return runWorkshopDraftSectionCommand(
    request, context.params, 'POST', workshopDraftSectionCommands.createEntry, 201,
  );
}

export function DELETE(request: Request, context: DraftEntriesRouteContext): Promise<Response> {
  return runWorkshopDraftSectionCommand(
    request, context.params, 'DELETE', workshopDraftSectionCommands.deleteEntries,
  );
}

export function PATCH(request: Request, context: DraftEntriesRouteContext): Promise<Response> {
  return runWorkshopDraftSectionCommand(
    request, context.params, 'PATCH', workshopDraftSectionCommands.editEntries,
  );
}
