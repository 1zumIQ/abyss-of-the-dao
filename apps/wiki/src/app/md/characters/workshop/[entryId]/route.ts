import {
  handleWorkshopEntryMarkdownRoute,
  type WorkshopEntryMarkdownParams,
} from '@/app/composition/publishing-server-composition';

// Rendered per request and never stored: a route handler's 404 is not stored,
// so a stored copy of an entry that left its Dataset would never be replaced.
// Each request reads the strongly consistent catalog pointer.
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<WorkshopEntryMarkdownParams> }) {
  return handleWorkshopEntryMarkdownRoute(params, 'character');
}
