import { wikiEntryEditorHttpHandlers } from '../../../_lib/handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request, context: { params: Promise<unknown> }): Promise<Response> {
  return wikiEntryEditorHttpHandlers.getRevision(request, context.params);
}
