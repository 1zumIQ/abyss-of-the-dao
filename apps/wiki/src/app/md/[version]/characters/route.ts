import { characterDirectoryRoute } from '@/platform/publishing/server/agent-markdown-routes';

// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export const GET = characterDirectoryRoute;
