import {
  generateLoreMarkdownStaticParams,
  handleLoreMarkdownRoute,
  type LoreMarkdownParams,
} from '../../../../../../../server/agent-markdown-routes';

export const dynamic = 'force-static';

export const generateStaticParams = generateLoreMarkdownStaticParams;

export async function GET(_request: Request, { params }: { params: Promise<LoreMarkdownParams> }) {
  return handleLoreMarkdownRoute(params, 'negotiated');
}
