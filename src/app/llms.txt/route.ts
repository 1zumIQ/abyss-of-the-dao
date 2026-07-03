import { createLlmsTxtResponse, renderLlmsTxt } from '../../server/agent-markdown';

export const dynamic = 'force-static';

export async function GET() {
  return createLlmsTxtResponse(renderLlmsTxt());
}
