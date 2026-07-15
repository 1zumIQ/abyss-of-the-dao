import 'server-only';

import type { VersionKey } from '@/modules/catalog/versioning';
import { GalleryClient } from '@/modules/catalog/gallery/client';
import { loadVersionGalleryData } from '@/modules/catalog/gallery/server';

export type VersionGalleryProps = {
  version: VersionKey;
  initialShareToastMessage?: string;
};

export async function VersionGallery({
  version,
  initialShareToastMessage,
}: VersionGalleryProps) {
  const data = await loadVersionGalleryData(version);

  return (
    <GalleryClient
      initialData={data}
      initialVersion={version}
      initialShareToastMessage={initialShareToastMessage}
    />
  );
}
