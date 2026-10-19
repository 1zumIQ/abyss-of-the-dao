import { notFound } from 'next/navigation';

import {
  WorkshopPreviewConsumerDirectoryPage,
} from '@/modules/local-preview/ui/session/WorkshopPreviewConsumerDirectoryPage';
import {
  waitForWorkshopPublicDirectoryRequest,
} from '#workshop/provider/public-directory-request';

import {
  isPublicRegistryNotFound,
  loadPublicPackageDirectory,
} from '../_lib/public-registry';

/**
 * Reads only the default directory projection, inside the directory page's Suspense boundary, so the Workshop
 * shell and directory chrome stream before the Registry read completes. Filters and search live in the client
 * URL state (nuqs); the client then walks the Registry cursor chain for one virtualized collection.
 */
export async function WorkshopDirectoryProjection() {
  await waitForWorkshopPublicDirectoryRequest();
  let result;
  try {
    result = await loadPublicPackageDirectory(null, 'all', null, null);
  } catch (error) {
    if (isPublicRegistryNotFound(error)) notFound();
    throw error;
  }
  return <WorkshopPreviewConsumerDirectoryPage initialProjection={result} />;
}
