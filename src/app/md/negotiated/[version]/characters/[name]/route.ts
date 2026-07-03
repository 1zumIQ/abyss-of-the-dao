import {
  generateCharacterMarkdownStaticParams,
  handleCharacterMarkdownRoute,
  type CharacterMarkdownParams,
} from '../../../../../../server/agent-markdown-routes';

export const dynamic = 'force-static';

export const generateStaticParams = generateCharacterMarkdownStaticParams;

export async function GET(_request: Request, { params }: { params: Promise<CharacterMarkdownParams> }) {
  return handleCharacterMarkdownRoute(params, 'negotiated');
}
