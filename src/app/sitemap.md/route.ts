import { createMarkdownDocumentResponse, renderAgentMarkdownSitemap } from '../../server/agent-markdown';

export const dynamic = 'force-static';

export async function GET() {
  return createMarkdownDocumentResponse(await renderAgentMarkdownSitemap());
}
