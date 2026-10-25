import { notFound } from 'next/navigation';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import {
  createLlmsTxtResponse,
  renderLlmsTxt,
} from '@daoyuan/publishing/markdown';
import { resolveMetadataBaseUrl } from '@/modules/catalog/publishing/server/site-url';

export const dynamic = 'force-static';

export async function GET() {
  if (!isAgentFriendlyEnabled(process.env)) notFound();
  return createLlmsTxtResponse(renderLlmsTxt(resolveMetadataBaseUrl()));
}
