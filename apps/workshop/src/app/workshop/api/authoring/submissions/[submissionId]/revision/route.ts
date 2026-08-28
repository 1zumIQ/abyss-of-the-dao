import {
  createAuthorRejectedRevisionHttpHandler,
} from '../../../_lib/rejected-revision-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type AuthoringRejectedRevisionRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function POST(
  request: Request,
  context: AuthoringRejectedRevisionRouteContext,
): Promise<Response> {
  return createAuthorRejectedRevisionHttpHandler(request, context.params);
}
