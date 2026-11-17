import { workshopDraftSectionReads } from '@daoyuan/editor/authoring/server/section-reads';
import { workshopDraftRelationsCommand } from '@daoyuan/editor/authoring/server/relation-command';

import { runWorkshopDraftSectionCommand } from '../../../authoring/_lib/section-mutation-executor';
import { readWorkshopDraftSection } from '../../../authoring/_lib/section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftRelationsRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftRelationsRouteContext): Promise<Response> {
  return readWorkshopDraftSection(request, context.params, workshopDraftSectionReads.relations);
}

export function PUT(request: Request, context: DraftRelationsRouteContext): Promise<Response> {
  return runWorkshopDraftSectionCommand(request, context.params, 'PUT', workshopDraftRelationsCommand);
}
