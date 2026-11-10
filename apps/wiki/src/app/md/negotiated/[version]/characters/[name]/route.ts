import {
  handleCharacterMarkdownRoute,
  type CharacterMarkdownParams,
} from '@/app/composition/publishing-server-composition';

export const dynamic = 'force-static';
// Catalog content: finite revalidation, see "KV consistency and ISR" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md. Entries render
// on demand; the handler answers unknown versions and entries with 404.
export const revalidate = 300;

export async function GET(_request: Request, { params }: { params: Promise<CharacterMarkdownParams> }) {
  return handleCharacterMarkdownRoute(params, 'negotiated');
}
