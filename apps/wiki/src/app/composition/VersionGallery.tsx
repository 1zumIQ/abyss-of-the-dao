import 'server-only';

import type { VersionKey } from '@daoyuan/catalog/versioning/policy';
import { GalleryClient } from '@/modules/catalog/gallery/client/GalleryClient';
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
