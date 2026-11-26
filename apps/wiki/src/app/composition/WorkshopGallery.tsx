import 'server-only';

import { GalleryClient } from '@/features/gallery/GalleryClient';
import { loadWorkshopGalleryData } from '@/features/gallery/gallery-data';
import { loadWorkshopListSearchSession } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';

/**
 * The gallery of every public Workshop character: the version gallery's page
 * over the catalog's character index and its Workshop search, which a
 * catalog may publish without.
 */
export async function WorkshopGallery() {
  const [data, searchSession] = await Promise.all([
    loadWorkshopGalleryData(),
    loadWorkshopListSearchSession('characters'),
  ]);

  return (
    <CatalogSearchSessionProvider session={searchSession}>
      <GalleryClient initialData={data} />
    </CatalogSearchSessionProvider>
  );
}
