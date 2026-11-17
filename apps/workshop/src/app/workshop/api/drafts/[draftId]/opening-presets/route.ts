import { workshopDraftSectionReads } from '@daoyuan/editor/authoring/server/section-reads';

import { workshopDraftSectionCommands } from '../../../authoring/_lib/section-commands';
import { runWorkshopDraftSectionCommand } from '../../../authoring/_lib/section-mutation-executor';
import { readWorkshopDraftSection } from '../../../authoring/_lib/section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftOpeningPresetsRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftOpeningPresetsRouteContext): Promise<Response> {
  return readWorkshopDraftSection(request, context.params, workshopDraftSectionReads.openingPresets);
}

export function PUT(request: Request, context: DraftOpeningPresetsRouteContext): Promise<Response> {
  return runWorkshopDraftSectionCommand(
    request, context.params, 'PUT', workshopDraftSectionCommands.updateOpeningPresets,
  );
}
