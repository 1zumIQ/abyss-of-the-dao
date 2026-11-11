import type { ReactNode } from 'react';
import { wikiWorkshopDatasets } from '@/platform/catalog';

/**
 * Above the gallery's loading boundary: the request's catalog and its
 * character index, so unusable bytes fail the response status instead of a
 * streamed shell, and deployment assets answer their 404 that is never
 * stored. The page reads the same index again from the reader's memo.
 */
export default async function WorkshopGalleryLayout({ children }: { children: ReactNode }) {
  await wikiWorkshopDatasets.requireIndex('character');
  return children;
}
