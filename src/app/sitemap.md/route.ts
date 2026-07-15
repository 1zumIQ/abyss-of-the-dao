import { notFound } from 'next/navigation';
import { isAgentFriendlyEnabled } from '../../config/agent-friendly.cjs';
import { createMarkdownDocumentResponse, renderAgentMarkdownSitemap } from '@/modules/catalog/publishing/server';

export const dynamic = 'force-static';

export async function GET() {
  if (!isAgentFriendlyEnabled()) notFound();
  return createMarkdownDocumentResponse(await renderAgentMarkdownSitemap());
}
