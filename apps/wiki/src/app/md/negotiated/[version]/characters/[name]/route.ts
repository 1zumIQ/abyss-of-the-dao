import {
  generateCharacterMarkdownStaticParams,
  handleCharacterMarkdownRoute,
  type CharacterMarkdownParams,
} from '@/app/composition/publishing-server-composition';

export const dynamic = 'force-static';

export const generateStaticParams = generateCharacterMarkdownStaticParams;

export async function GET(_request: Request, { params }: { params: Promise<CharacterMarkdownParams> }) {
  return handleCharacterMarkdownRoute(params, 'negotiated');
}
