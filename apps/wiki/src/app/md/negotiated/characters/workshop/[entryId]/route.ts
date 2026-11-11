import {
  handleWorkshopEntryMarkdownRoute,
  type WorkshopEntryMarkdownParams,
} from '@/app/composition/publishing-server-composition';

export const dynamic = 'force-static';
// Catalog content: finite revalidation, see "KV consistency and ISR" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md. Workshop entries
// render on demand; the handler answers unpublished entries with 404.
export const revalidate = 300;

export async function GET(_request: Request, { params }: { params: Promise<WorkshopEntryMarkdownParams> }) {
  return handleWorkshopEntryMarkdownRoute(params, 'character');
}
