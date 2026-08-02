import { notFound } from 'next/navigation';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import {
  createMarkdownDocumentResponse,
  renderAgentMarkdownSitemap,
} from '@/modules/catalog/publishing/server/agent-markdown';

export const dynamic = 'force-static';

export async function GET() {
  if (!isAgentFriendlyEnabled(process.env)) notFound();
  return createMarkdownDocumentResponse(await renderAgentMarkdownSitemap());
}
