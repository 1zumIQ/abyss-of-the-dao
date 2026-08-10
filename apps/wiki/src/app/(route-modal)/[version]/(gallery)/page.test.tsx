import { describe, expect, it, vi } from 'vitest';

vi.mock('@/app/composition/VersionGallery', () => ({
  VersionGallery: () => null,
}));

vi.mock('@/modules/catalog/gallery/ui/GalleryLoadingState', () => ({
  GalleryLoadingState: () => null,
}));

import * as galleryPage from './page';

describe('Gallery page cache contract', () => {
  it('publishes a finite force-static ISR policy', () => {
    expect(galleryPage).toMatchObject({
      dynamic: 'force-static',
      dynamicParams: false,
      revalidate: 604800,
    });
  });
});
