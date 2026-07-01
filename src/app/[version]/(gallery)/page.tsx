import { Suspense } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { notFound } from 'next/navigation';
import { CONCRETE_VERSION_KEYS, normalizeVersionKey, type VersionKey } from '../../../config/versions';
import { GalleryClient } from '../../../components/GalleryClient';
import { GalleryLoadingState } from '../../../components/LoadingViews';
import { getVersionDataset } from '../../../server/character-data';

export const dynamicParams = false;

export function generateStaticParams() {
  return CONCRETE_VERSION_KEYS.map((version) => ({ version }));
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
      <SpeedInsights />
      <Analytics />
    </>
  );
}
