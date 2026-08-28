import {
  getWorkshopAuthoringValidationFindings,
} from '../../../_lib/authoring-validation-findings-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftValidationFindingsRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(
  request: Request,
  context: DraftValidationFindingsRouteContext,
): Promise<Response> {
  return getWorkshopAuthoringValidationFindings(request, context.params);
}
