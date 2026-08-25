import {
  workshopAuthoringReadHttpHandlers,
} from '../../../_lib/authoring-read-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftValidationFindingsRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(
  request: Request,
  context: DraftValidationFindingsRouteContext,
): Promise<Response> {
  return workshopAuthoringReadHttpHandlers.getValidationFindings(request, context.params);
}
