import { workshopAuthoringSectionMutationHandlers } from '../../../../authoring/_lib/section-mutation-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.disableEntryRecursion(request, context.params);
}
