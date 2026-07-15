import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { PUBLISHED_VERSION_KEYS, normalizeVersionKey, type VersionKey } from '@/modules/catalog/versioning';
import { getVersionDataset } from '@/modules/catalog/character/query';
import { GalleryClient } from '../../../components/GalleryClient';
import { GalleryLoadingState } from '../../../components/LoadingViews';

export const dynamicParams = false;

export function generateStaticParams() {
  return PUBLISHED_VERSION_KEYS.map((version) => ({ version }));
}

export async function VersionGallery({
  version,
  initialShareToastMessage,
}: {
  version: VersionKey;
  initialShareToastMessage?: string;
}) {
  const data = await getVersionDataset(version);

  return (
    <GalleryClient
      initialData={data}
      initialVersion={version}
      initialShareToastMessage={initialShareToastMessage}
    />
  );
}

export default async function VersionPage({ params }: { params: Promise<{ version: string }> }) {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  return (
    <>
      <Suspense fallback={<GalleryLoadingState />}>
        <VersionGallery version={version} />
      </Suspense>
    </>
  );
}
