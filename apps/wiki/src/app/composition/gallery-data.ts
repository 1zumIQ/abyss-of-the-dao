import 'server-only';

import { resolveGalleryFeaturedTop } from '@daoyuan/applause/server/featured-top';
import { createGalleryDataLoader } from '@daoyuan/catalog-gallery/server';
import {
  applauseCatalogRuntime,
  getApplauseRuntimeServices,
} from '@/modules/catalog/applause/server';
import { wikiCatalog } from '@/platform/catalog';

/** Gallery data over the Wiki catalog, featuring the configured Applause runtime's top characters. */
export const wikiGalleryData = createGalleryDataLoader({
  catalog: wikiCatalog,
  loadFeaturedTop: async (version) => {
    const services = getApplauseRuntimeServices(applauseCatalogRuntime);
    return resolveGalleryFeaturedTop({
      version,
      repository: services.repository,
      publishedVersionKeys: applauseCatalogRuntime.publishedVersionKeys,
      loadDataset: applauseCatalogRuntime.loadFeaturedTopDataset,
    });
  },
});
