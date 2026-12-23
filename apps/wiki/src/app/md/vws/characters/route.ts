import { workshopDirectoryRoute } from '@/platform/publishing/server/agent-markdown-routes';

// Rendered per request and never stored, as the entries it lists: each request
// reads the strongly consistent catalog pointer.
export const dynamic = 'force-dynamic';

export const GET = workshopDirectoryRoute('character');
