import { workshopEntryRoute } from '@/platform/publishing/server/agent-markdown-routes';

// Rendered per request and never stored: a route handler's 404 is not stored,
// so a stored copy of an entry that left its Dataset would never be replaced.
// Each request reads the strongly consistent catalog pointer.
export const dynamic = 'force-dynamic';

export const GET = workshopEntryRoute('character');
