import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { GalleryLoadingState } from '../../../components/LoadingViews';
import { normalizeVersionKey } from '../../../config/versions';
import { VersionGallery } from '../(gallery)/page';

export async function ModalBackgroundGallery({ rawVersion }: { rawVersion: string }) {
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  // The @modal slot owns detail content; children preserve the background Gallery.
  return (
    <Suspense fallback={<GalleryLoadingState />}>
      <VersionGallery version={version} />
    </Suspense>
  );
}
